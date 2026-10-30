/**
 * "Plan with AI": draft a trip with the person's own AI provider key, check it, let them edit it, and
 * only then save it (docs/design/AI-ITINERARY-BYOK.md, design A).
 *
 * Flow: setup form -> working (cancellable) -> preview (edit / discard) -> save -> trip editor.
 * Nothing reaches our server before the person presses "Save as new trip", and then it is the checked
 * draft only (POST /api/trips/import). The key stays in this tab's memory (modules/ai/keyStore.ts).
 *
 * Loaded on demand from dashboard.ts when "Plan with AI" is pressed.
 */

import { AI_PROVIDERS, providerById, type AiProvider } from '@/data/aiProviders';
import { engageModalFocus, type ModalFocusHandle } from '@/modules/modalFocus';
import { clearAiKey, getAiKey, setAiKey } from '@/modules/ai/keyStore';
import { cleanText, cleanNotes, validateDraft, type DraftWarning, type DraftWindow, type TripDraft } from '@/modules/ai/draft';
import { planTrip } from '@/modules/ai/plan';
import { listModels, pickAlternativeModel, pickDefaultModel, type ModelChoice } from '@/modules/ai/models';
import {
  endDateOf,
  MAX_PROMPT_CHARS,
  MAX_REQUEST_DAYS,
  STYLE_LABELS,
  TRIP_STYLES,
  validateRequest,
  type PlanRequest,
  type RequestProblem,
  type TripStyle,
} from '@/modules/ai/prompt';
import { AiProviderError, isTransient, type RetryInfo } from '@/modules/ai/providers';
import { el, field, renderPreview, setFieldError } from './aiPlannerView';

/** Seams for tests; production uses fetch, the API client and a real navigation. */
export interface PlannerDeps {
  fetchImpl?: typeof fetch;
  importTrip?: (draft: TripDraft) => Promise<{ id: number | string }>;
  navigate?: (url: string) => void;
  /** Test seam: pauses before each automatic retry of an overloaded provider. */
  retryDelaysMs?: readonly number[];
}

let deps: PlannerDeps = {};
export function __setPlannerDeps(next: PlannerDeps): void {
  deps = next;
}

type Pane = 'setup' | 'working' | 'error' | 'preview';

interface State {
  root: HTMLElement;
  focus: ModalFocusHandle;
  pane: Pane;
  abort: AbortController | null;
  tick: ReturnType<typeof setInterval> | null;
  draft: TripDraft | null;
  warnings: DraftWarning[];
  window: DraftWindow | null;
  saving: boolean;
  /** Model of the last generation that failed, so "Try another model" can avoid it. */
  failedModel: string;
}

/** Above this many days the form warns that the answer takes longer. */
export const LONG_TRIP_DAYS = 10;

let state: State | null = null;

const PANES: Pane[] = ['setup', 'working', 'error', 'preview'];

function paneEl(name: Pane): HTMLElement {
  return state!.root.querySelector<HTMLElement>(`[data-pane="${name}"]`)!;
}

function show(name: Pane): void {
  if (!state) return;
  state.pane = name;
  for (const p of PANES) {
    const node = paneEl(p);
    if (p === name) node.removeAttribute('hidden');
    else node.setAttribute('hidden', '');
  }
  const heading = paneEl(name).querySelector<HTMLElement>('[data-heading]');
  heading?.focus();
}

function stopTick(): void {
  if (state?.tick) clearInterval(state.tick);
  if (state) state.tick = null;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export interface ErrorText {
  title: string;
  detail: string;
  hint: string;
}

/** What to tell the person about a failed provider call. A provider 429 is shown as it is. */
export function describeError(err: unknown, provider: AiProvider): ErrorText {
  if (!(err instanceof AiProviderError)) {
    return { title: 'Something went wrong', detail: '', hint: 'Nothing was saved. Try again in a moment.' };
  }
  switch (err.kind) {
    case 'rate_limit':
      return {
        title: `${provider.label} is limiting your requests`,
        detail: err.message,
        hint:
          (err.retryAfterS !== undefined ? `The provider asks you to wait about ${err.retryAfterS} seconds. ` : 'Wait a little and try again. ') +
          'This limit belongs to your provider account (free tiers are small and change); TravelMap adds none. You can also try another model or provider.',
      };
    case 'model_unavailable':
      return {
        title: 'That model is not available',
        detail: err.message,
        hint: `${provider.label} no longer offers this model name, or your key cannot use it. Load the models your key can use and pick one.`,
      };
    case 'auth':
      return {
        title: `${provider.label} did not accept the request`,
        detail: err.message,
        hint: 'Check that the key is complete and active, and that the model name exists for your account.',
      };
    case 'network':
      return {
        title: 'Could not reach the provider',
        detail: '',
        hint: 'Check your connection. A VPN, firewall or browser extension that blocks requests to the provider can also cause this.',
      };
    case 'timeout':
      return {
        title: 'The provider stopped answering',
        detail: err.message,
        hint: 'Nothing was lost on your side. Try again, ask for fewer days, or pick a faster model (a "flash" or "mini" one).',
      };
    case 'server':
      return { title: `${provider.label} had a problem`, detail: err.message, hint: 'This is on the provider side. Try again later.' };
    case 'blocked':
      return { title: 'The provider declined to answer', detail: err.message, hint: 'Rephrase the request and try again.' };
    case 'truncated':
      return { title: 'The answer was cut off', detail: '', hint: 'Ask for fewer days or a lighter pace and try again.' };
    case 'too_large':
      return { title: 'The answer was too large', detail: '', hint: 'Ask for fewer days and try again.' };
    default:
      return { title: 'The provider answered in an unexpected way', detail: err.message, hint: 'Try again, or pick another model.' };
  }
}

/** Plain text for a failed save. */
export function describeSaveError(err: unknown): string {
  const e = err as { status?: number; issues?: Array<{ message: string }> } | null;
  if (e?.status === 422) {
    const first = e.issues?.[0]?.message;
    return `TravelMap could not accept this trip${first ? `: ${first}` : ''}. Remove or fix the part it points at and save again.`;
  }
  if (e?.status === 413) return 'This draft is too large to save. Remove some days and try again.';
  if (e?.status === 429) return 'You have saved several AI trips in a short time. Wait a while and try again; your draft is still here.';
  if (err instanceof TypeError) return 'Could not reach TravelMap. Check your connection and try again; your draft is still here.';
  return 'The trip could not be saved. Your draft is still here; try again.';
}

// ---------------------------------------------------------------------------
// Building the dialog
// ---------------------------------------------------------------------------

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildSetup(): HTMLElement {
  const provider = el('select', { name: 'ai-provider' });
  for (const p of AI_PROVIDERS) provider.append(el('option', { value: p.id }, p.label));

  const key = el('input', {
    type: 'password',
    name: 'ai-provider-secret',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    'data-lpignore': 'true',
    'data-1p-ignore': 'true',
    'data-form-type': 'other',
  });
  key.value = getAiKey();

  const model = el('input', { type: 'text', name: 'ai-model', autocomplete: 'off', spellcheck: 'false', maxlength: '100' });
  const loadBtn = el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-load-models' }, 'Load available models');
  const modelList = el('select', { name: 'ai-model-list' });
  const modelListGroup = field({ id: 'ai-model-list', label: 'Available models', control: modelList, hint: 'Models your key can use for text. Picking one fills the model field above.' });
  modelListGroup.setAttribute('hidden', '');
  const modelStatus = el('p', { class: 'ai-hint', id: 'ai-model-status', role: 'status' });
  const prompt = el('textarea', { name: 'ai-prompt', rows: '4', maxlength: String(MAX_PROMPT_CHARS + 500) });
  prompt.setAttribute('placeholder', 'e.g. A food and temples trip around Kyoto and Osaka with one quiet day');
  const start = el('input', { type: 'date', name: 'ai-start', min: todayIso() });
  const days = el('input', { type: 'number', name: 'ai-days', min: '1', max: String(MAX_REQUEST_DAYS), step: '1', inputmode: 'numeric' });
  days.value = '5';
  const daysHint = (): void => {
    const hint = document.getElementById('ai-days-hint');
    if (!hint) return;
    const n = Number(days.value);
    if (n > LONG_TRIP_DAYS) {
      hint.textContent = `Trips of more than ${LONG_TRIP_DAYS} days take longer to write, often several minutes. You can follow the progress and cancel at any time. For a faster answer, plan the trip in parts.`;
      hint.removeAttribute('hidden');
    } else {
      hint.textContent = '';
      hint.setAttribute('hidden', '');
    }
  };
  days.addEventListener('input', daysHint);
  const style = el('select', { name: 'ai-style' });
  for (const s of TRIP_STYLES) style.append(el('option', { value: s }, STYLE_LABELS[s]));
  style.value = 'balanced';

  const keyHint = el('p', { class: 'ai-hint', id: 'ai-key-note' });
  const keyLink = el('a', { href: '#', target: '_blank', rel: 'noopener noreferrer' }, 'Get a key');
  const costNote = el('span', {});
  keyHint.append(keyLink, ' ', costNote);
  const syncProvider = (): void => {
    const p = providerById(provider.value) ?? AI_PROVIDERS[0]!;
    keyLink.setAttribute('href', p.keyPageUrl);
    keyLink.textContent = `Get a key from ${p.label}`;
    costNote.textContent = p.costNote;
    model.setAttribute('placeholder', `${p.defaultModel} (default)`);
    // A list belongs to one provider and one key: forget it when either changes.
    modelList.replaceChildren();
    modelListGroup.setAttribute('hidden', '');
    modelStatus.textContent = '';
  };
  provider.addEventListener('change', syncProvider);
  syncProvider();
  key.addEventListener('input', () => {
    modelList.replaceChildren();
    modelListGroup.setAttribute('hidden', '');
  });
  loadBtn.addEventListener('click', () => void loadModels());
  modelList.addEventListener('change', () => {
    model.value = modelList.value;
  });
  model.addEventListener('input', () => {
    const i = Array.from(modelList.options).findIndex((o) => o.value === model.value.trim());
    modelList.selectedIndex = i;
  });

  const form = el('form', { id: 'ai-setup-form', novalidate: true });
  form.append(
    el(
      'p',
      { class: 'ai-privacy' },
      'Your key stays in this tab\'s memory. It is sent only to the provider you pick below, never to TravelMap, and it is forgotten when you reload or close the page. ' +
        'Use a key with a spending limit. TravelMap does not provide or pay for any AI.',
    ),
    field({ id: 'ai-provider', label: 'AI provider', control: provider }),
    field({ id: 'ai-key', label: 'Your API key', control: key }),
    keyHint,
    field({ id: 'ai-model', label: 'Model (optional)', control: model, hint: 'Leave empty for the default. Model names change: enter your key and load the list, or type a name.' }),
    el('div', { class: 'form-actions' }, loadBtn),
    modelStatus,
    modelListGroup,
    field({ id: 'ai-prompt', label: 'What kind of trip do you want?', control: prompt, hint: `Up to ${MAX_PROMPT_CHARS} characters. Only this text is sent to the provider.` }),
    el('div', { class: 'form-row' }, field({ id: 'ai-start', label: 'First day', control: start }), field({ id: 'ai-days', label: `Number of days (1 to ${MAX_REQUEST_DAYS})`, control: days })),
    el('p', { class: 'ai-hint', id: 'ai-days-hint', role: 'status', hidden: true }),
    field({ id: 'ai-style', label: 'Pace', control: style }),
    el('p', { class: 'field-error', id: 'ai-setup-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-cancel' }, 'Cancel'),
      el('button', { type: 'submit', class: 'btn btn-primary', id: 'ai-generate' }, 'Generate draft'),
    ),
  );

  return el(
    'section',
    { 'data-pane': 'setup' },
    el('h2', { id: 'ai-title', tabindex: '-1', 'data-heading': true }, 'Plan with AI'),
    form,
  );
}

function buildWorking(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'working', hidden: true, 'aria-busy': 'true' },
    el('h2', { tabindex: '-1', 'data-heading': true }, 'Drafting your trip'),
    el('p', { id: 'ai-working-text', role: 'status', 'aria-live': 'polite' }, 'Asking the provider. The first words can take a minute.'),
    el('progress', { 'aria-label': 'Waiting for the provider' }),
    el('p', { class: 'ai-hint', id: 'ai-elapsed' }, 'Elapsed: 0 seconds'),
    el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-stop' }, 'Cancel')),
  );
}

function buildError(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'error', hidden: true },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-error-title' }, 'Could not draft the trip'),
    el('p', { id: 'ai-error-detail', role: 'alert' }),
    el('ul', { id: 'ai-error-list', class: 'ai-warnings' }),
    el('p', { id: 'ai-error-hint', class: 'ai-hint' }),
    el(
      'div',
      { class: 'form-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-back' }, 'Back to request'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-error-load', hidden: true }, 'Load available models'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-error-alt', hidden: true }, 'Try another model'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-retry' }, 'Try again'),
    ),
  );
}

function buildPreview(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'preview', hidden: true },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-preview-title' }, 'Review the draft'),
    el('div', { id: 'ai-preview-body' }),
    el('p', { class: 'field-error', id: 'ai-save-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions', id: 'ai-preview-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-discard' }, 'Discard draft'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-edit-request' }, 'Change the request'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-save' }, 'Save as new trip'),
    ),
    el(
      'div',
      { class: 'form-actions', id: 'ai-discard-confirm', hidden: true, role: 'group', 'aria-label': 'Confirm discarding the draft' },
      el('span', { class: 'ai-confirm-text' }, 'Discard this draft? It cannot be recovered; generating again uses your provider quota.'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-discard-no' }, 'Keep draft'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-discard-yes' }, 'Yes, discard'),
    ),
  );
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------

function readRequest(): { provider: AiProvider; model: string; request: PlanRequest } {
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
  return {
    provider: providerById(val('ai-provider')) ?? AI_PROVIDERS[0]!,
    model: val('ai-model').trim(),
    request: {
      prompt: val('ai-prompt'),
      days: Number(val('ai-days')),
      style: val('ai-style') as TripStyle,
      startDate: val('ai-start'),
    },
  };
}

const FIELD_ID: Record<RequestProblem['field'], string> = { prompt: 'ai-prompt', days: 'ai-days', startDate: 'ai-start', style: 'ai-style' };

function showSetupErrors(problems: RequestProblem[], keyMissing: boolean): boolean {
  for (const id of ['ai-key', 'ai-prompt', 'ai-days', 'ai-start', 'ai-style']) setFieldError(id, null);
  let first: string | null = null;
  if (keyMissing) {
    setFieldError('ai-key', 'Paste your API key. It is used only for this request.');
    first = 'ai-key';
  }
  for (const p of problems) {
    const id = FIELD_ID[p.field];
    setFieldError(id, p.message);
    first ??= id;
  }
  if (first) document.getElementById(first)?.focus();
  return first !== null;
}

function showFailure(title: string, detail: string, hint: string, list: readonly string[] = [], offerModels = false, offerAlt = false): void {
  const altBtn = document.getElementById('ai-error-alt')!;
  if (offerAlt) altBtn.removeAttribute('hidden');
  else altBtn.setAttribute('hidden', '');
  const loadBtn = document.getElementById('ai-error-load')!;
  if (offerModels) loadBtn.removeAttribute('hidden');
  else loadBtn.setAttribute('hidden', '');
  document.getElementById('ai-error-title')!.textContent = title;
  document.getElementById('ai-error-detail')!.textContent = detail;
  const ul = document.getElementById('ai-error-list')!;
  ul.replaceChildren(...list.map((m) => el('li', {}, m)));
  document.getElementById('ai-error-hint')!.textContent = hint;
  show('error');
}

async function generate(): Promise<void> {
  if (!state || state.pane === 'working') return;
  const parsed = readRequest();
  const key = (document.getElementById('ai-key') as HTMLInputElement).value.trim();
  const problems = validateRequest(parsed.request);
  if (showSetupErrors(problems, key === '')) return;

  setAiKey(key);
  const windowRange: DraftWindow = { start: parsed.request.startDate, end: endDateOf(parsed.request.startDate, parsed.request.days) };
  const abort = new AbortController();
  state.abort = abort;
  state.window = windowRange;

  const started = Date.now();
  const working = document.getElementById('ai-working-text')!;
  const setWorking = (text: string): void => {
    if (working.textContent !== text) working.textContent = text;
  };
  setWorking(`Asking ${parsed.provider.label}. The first words can take a minute.`);
  document.getElementById('ai-elapsed')!.textContent = 'Elapsed: 0 seconds';
  show('working');
  stopTick();
  // Progress arrives many times a second; the live region is refreshed once a second at most.
  let received = 0;
  let announced = 0;
  state.tick = setInterval(() => {
    const s = Math.floor((Date.now() - started) / 1000);
    const node = document.getElementById('ai-elapsed');
    if (node) node.textContent = `Elapsed: ${s} ${s === 1 ? 'second' : 'seconds'}`;
    if (received !== announced) {
      announced = received;
      setWorking(`Receiving the plan... ${received.toLocaleString('en-US')} characters`);
    }
  }, 1000);
  const onRetry = (info: RetryInfo): void => {
    const secs = Math.max(1, Math.round(info.delayMs / 1000));
    setWorking(`The provider is busy. Retrying in ${secs} ${secs === 1 ? 'second' : 'seconds'} (retry ${info.retry} of ${info.of})...`);
  };

  try {
    const result = await planTrip({
      provider: parsed.provider,
      apiKey: getAiKey(),
      model: parsed.model,
      request: parsed.request,
      signal: abort.signal,
      fetchImpl: deps.fetchImpl,
      onProgress: (chars) => {
        received = chars;
      },
      onRetry,
      retryDelaysMs: deps.retryDelaysMs,
    });
    if (!state || state.abort !== abort) return; // cancelled or closed meanwhile
    stopTick();
    if (!result.ok) {
      showFailure(
        'The answer was not a usable trip',
        'The AI answered, but its trip failed the checks below. Nothing was saved.',
        'Try again (answers differ each time), ask for fewer days, or pick another model.',
        result.errors,
      );
      return;
    }
    state.draft = result.draft;
    state.warnings = result.warnings;
    renderPreviewPane();
    show('preview');
  } catch (err) {
    if (!state || state.abort !== abort) return;
    stopTick();
    if (err instanceof AiProviderError && err.kind === 'aborted') {
      show('setup');
      return;
    }
    const t = describeError(err, parsed.provider);
    const overloaded = err instanceof AiProviderError && isTransient(err);
    state.failedModel = parsed.model || parsed.provider.defaultModel;
    showFailure(t.title, t.detail, t.hint, [], err instanceof AiProviderError && err.kind === 'model_unavailable', overloaded);
  }
}

let loadingModels: AbortController | null = null;

/** Fill the model select from a provider list and select (and type into the model field) `chosen`. */
function applyModelList(models: readonly ModelChoice[], chosen: string): string {
  const select = document.getElementById('ai-model-list') as HTMLSelectElement;
  select.replaceChildren(...models.map((m) => el('option', { value: m.id }, m.label)));
  select.value = chosen;
  (document.getElementById('ai-model') as HTMLInputElement).value = chosen;
  select.closest('.form-group')?.removeAttribute('hidden');
  return chosen;
}

let switchingModel = false;

/** After an overload that outlasted the retries: list the models, pick a different one and run again. */
async function tryAnotherModel(): Promise<void> {
  if (!state || switchingModel) return;
  const provider = readRequest().provider;
  const key = getAiKey();
  const hint = document.getElementById('ai-error-hint')!;
  const btn = document.getElementById('ai-error-alt') as HTMLButtonElement;
  switchingModel = true;
  btn.disabled = true;
  hint.textContent = `Asking ${provider.label} which other models your key can use...`;
  const abort = new AbortController();
  loadingModels?.abort();
  loadingModels = abort;
  try {
    const models = await listModels({ provider, apiKey: key, signal: abort.signal, fetchImpl: deps.fetchImpl });
    if (!state || loadingModels !== abort) return;
    const failed = state.failedModel || provider.defaultModel;
    const alt = pickAlternativeModel(provider, models, failed);
    if (!alt) {
      hint.textContent = 'No other model was found for your key. Go back to the request, pick or type a model, or try again later.';
      return;
    }
    applyModelList(models, alt);
    document.getElementById('ai-model-status')!.textContent = `${models.length} ${models.length === 1 ? 'model' : 'models'} available. Selected: ${alt}.`;
    void generate();
  } catch (err) {
    if (!state || loadingModels !== abort) return;
    if (err instanceof AiProviderError && err.kind === 'aborted') return;
    const t = describeError(err, provider);
    hint.textContent = [t.title, t.detail].filter(Boolean).join(': ') + (t.hint ? `. ${t.hint}` : '');
  } finally {
    switchingModel = false;
    if (loadingModels === abort) loadingModels = null;
    btn.disabled = false;
  }
}

/** Ask the chosen provider which models the key can use, fill the select and preselect a good default. */
async function loadModels(): Promise<void> {
  if (!state) return;
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement).value;
  const provider = providerById(val('ai-provider')) ?? AI_PROVIDERS[0]!;
  const keyValue = val('ai-key').trim();
  const status = document.getElementById('ai-model-status')!;
  const btn = document.getElementById('ai-load-models') as HTMLButtonElement;
  setFieldError('ai-key', null);
  if (keyValue === '') {
    setFieldError('ai-key', 'Paste your API key first; it is needed to ask the provider which models you can use.');
    document.getElementById('ai-key')?.focus();
    return;
  }
  loadingModels?.abort();
  const abort = new AbortController();
  loadingModels = abort;
  btn.disabled = true;
  status.textContent = `Asking ${provider.label} for your models...`;
  try {
    const models = await listModels({ provider, apiKey: keyValue, signal: abort.signal, fetchImpl: deps.fetchImpl });
    if (!state || loadingModels !== abort) return;
    setAiKey(keyValue);
    const typed = (document.getElementById('ai-model') as HTMLInputElement).value.trim();
    // Keep what the person typed when the provider still has it; otherwise choose the best default.
    const chosen = applyModelList(models, models.some((m) => m.id === typed) ? typed : pickDefaultModel(provider, models));
    status.textContent = `${models.length} ${models.length === 1 ? 'model' : 'models'} available. Selected: ${chosen}.`;
  } catch (err) {
    if (!state || loadingModels !== abort) return;
    if (err instanceof AiProviderError && err.kind === 'aborted') return;
    const t = describeError(err, provider);
    status.textContent = [t.title, t.detail].filter(Boolean).join(': ') + (t.hint ? `. ${t.hint}` : '');
  } finally {
    if (loadingModels === abort) {
      loadingModels = null;
      btn.disabled = false;
    }
  }
}

function renderPreviewPane(): void {
  if (!state?.draft) return;
  const body = document.getElementById('ai-preview-body')!;
  body.replaceChildren(
    renderPreview(state.draft, state.warnings, {
      onRemoveDestination: (di) => mutate((d) => d.destinations.splice(di, 1)),
      onRemoveDay: (di, yi) => mutate((d) => d.destinations[di]?.days.splice(yi, 1)),
      onRemoveActivity: (di, yi, ai) => mutate((d) => d.destinations[di]?.days[yi]?.activities.splice(ai, 1)),
    }),
  );
}

function mutate(fn: (d: TripDraft) => unknown): void {
  if (!state?.draft || state.saving) return;
  fn(state.draft);
  renderPreviewPane();
  document.getElementById('ai-preview-title')?.focus();
}

/** Text edits in the preview go straight into the draft. */
function onPreviewInput(e: Event): void {
  if (!state?.draft || !(e.target instanceof HTMLElement)) return;
  const t = e.target as HTMLInputElement | HTMLTextAreaElement;
  const trip = t.dataset['trip'];
  if (trip === 'name') state.draft.name = t.value;
  else if (trip === 'description') state.draft.description = t.value;
  else if (t.dataset['act']) {
    const [di, yi, ai] = t.dataset['act'].split('.').map(Number) as [number, number, number];
    const act = state.draft.destinations[di]?.days[yi]?.activities[ai];
    if (act) act.name = t.value;
  }
}

async function save(): Promise<void> {
  if (!state?.draft || state.saving || !state.window) return;
  const err = document.getElementById('ai-save-error')!;
  const showErr = (m: string | null): void => {
    err.textContent = m ?? '';
    if (m) err.removeAttribute('hidden');
    else err.setAttribute('hidden', '');
  };
  showErr(null);

  // Re-check what the person edited with the same rules the model output went through.
  const edited: TripDraft = {
    ...state.draft,
    name: cleanText(state.draft.name, 255),
    description: cleanNotes(state.draft.description ?? '', 2000) || null,
  };
  if (edited.destinations.length === 0) {
    showErr('Keep at least one destination, or discard the draft.');
    return;
  }
  if (edited.destinations.some((d) => d.days.some((y) => y.activities.some((a) => cleanText(a.name, 255) === '')))) {
    showErr('An activity has no name. Give it one or remove it.');
    return;
  }
  const checked = validateDraft(edited, state.window);
  if (!checked.ok) {
    showErr(checked.errors[0] ?? 'The draft needs a fix before it can be saved.');
    return;
  }

  state.saving = true;
  const btn = document.getElementById('ai-save') as HTMLButtonElement;
  btn.disabled = true;
  btn.textContent = 'Saving...';
  paneEl('preview').setAttribute('aria-busy', 'true');
  try {
    const importTrip = deps.importTrip ?? (await import('@/api/client')).importTrip;
    const trip = await importTrip(checked.draft);
    const url = `trip-edit.html?tripId=${encodeURIComponent(String(trip.id))}`;
    (deps.navigate ?? ((u: string) => { window.location.href = u; }))(url);
  } catch (e) {
    if (!state) return;
    state.saving = false;
    btn.disabled = false;
    btn.textContent = 'Save as new trip';
    paneEl('preview').removeAttribute('aria-busy');
    showErr(describeSaveError(e));
  }
}

function discard(): void {
  if (!state) return;
  state.draft = null;
  state.warnings = [];
  document.getElementById('ai-discard-confirm')!.setAttribute('hidden', '');
  document.getElementById('ai-preview-actions')!.removeAttribute('hidden');
  show('setup');
}

// ---------------------------------------------------------------------------
// Open / close
// ---------------------------------------------------------------------------

export function closeAiPlanner(): void {
  if (!state || state.saving) return;
  state.abort?.abort();
  loadingModels?.abort();
  loadingModels = null;
  stopTick();
  state.focus.release();
  state.root.remove();
  state = null;
}

export function isAiPlannerOpen(): boolean {
  return state !== null;
}

/** Open the dialog (idempotent). Returns the overlay element. */
export function openAiPlanner(): HTMLElement {
  if (state) return state.root;

  const modal = el('div', { class: 'modal ai-modal' }, buildSetup(), buildWorking(), buildError(), buildPreview());
  const root = el('div', { class: 'overlay', id: 'ai-planner-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ai-title' }, modal);
  document.body.append(root);

  const focus = engageModalFocus({
    modal: root,
    initialFocus: () => document.getElementById('ai-provider'),
    inertTargets: () => [document.querySelector('.container')],
    // Escape never throws a draft away or drops a save in flight; while waiting it cancels the request.
    canClose: () => state !== null && !state.saving && (state.pane === 'setup' || state.pane === 'error' || state.pane === 'working'),
    requestClose: () => {
      if (state?.pane === 'working') {
        state.abort?.abort();
        return;
      }
      closeAiPlanner();
    },
  });
  state = { root, focus, pane: 'setup', abort: null, tick: null, draft: null, warnings: [], window: null, saving: false, failedModel: '' };

  root.addEventListener('click', (e) => {
    if (e.target === root && state && (state.pane === 'setup' || state.pane === 'error')) closeAiPlanner();
  });
  document.getElementById('ai-setup-form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    void generate();
  });
  document.getElementById('ai-cancel')!.addEventListener('click', closeAiPlanner);
  document.getElementById('ai-stop')!.addEventListener('click', () => state?.abort?.abort());
  document.getElementById('ai-back')!.addEventListener('click', () => show('setup'));
  document.getElementById('ai-error-load')!.addEventListener('click', () => {
    show('setup');
    void loadModels();
  });
  document.getElementById('ai-error-alt')!.addEventListener('click', () => void tryAnotherModel());
  document.getElementById('ai-retry')!.addEventListener('click', () => void generate());
  document.getElementById('ai-edit-request')!.addEventListener('click', () => show('setup'));
  document.getElementById('ai-save')!.addEventListener('click', () => void save());
  document.getElementById('ai-discard')!.addEventListener('click', () => {
    document.getElementById('ai-preview-actions')!.setAttribute('hidden', '');
    const c = document.getElementById('ai-discard-confirm')!;
    c.removeAttribute('hidden');
    document.getElementById('ai-discard-no')!.focus();
  });
  document.getElementById('ai-discard-no')!.addEventListener('click', () => {
    document.getElementById('ai-discard-confirm')!.setAttribute('hidden', '');
    document.getElementById('ai-preview-actions')!.removeAttribute('hidden');
    document.getElementById('ai-discard')!.focus();
  });
  document.getElementById('ai-discard-yes')!.addEventListener('click', discard);
  document.getElementById('ai-preview-body')!.addEventListener('input', onPreviewInput);
  return root;
}

/** For the sign-out path and tests: forget the key and close. */
export function resetAiPlanner(): void {
  clearAiKey();
  if (state) {
    state.saving = false;
    closeAiPlanner();
  }
}
