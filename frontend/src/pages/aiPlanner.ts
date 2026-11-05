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

import '@/styles/ai-planner.css';
import { AI_PROVIDERS, providerById, type AiProvider } from '@/data/aiProviders';
import { engageModalFocus, type ModalFocusHandle } from '@/modules/modalFocus';
import { clearAiKey, getAiKey, setAiKey } from '@/modules/ai/keyStore';
import { cleanText, cleanNotes, validateDraft, type DraftWarning, type DraftWindow, type TripDraft } from '@/modules/ai/draft';
import { carryNotes, MAX_ADJUSTMENTS, removeStop, routeChanged, setStopDates, setStopNote } from '@/modules/ai/routeEdit';
import { MAX_ROUTE_NOTE_CHARS, requestOutline, type Outline } from '@/modules/ai/outline';
import { preferencesBlock, requestQuestions, withTastesQuestion, type Question } from '@/modules/ai/questions';
import { QuestionCarousel } from '@/modules/ai/carousel';
import { CityPlan } from '@/modules/ai/cityPlan';
import { requestHotelOptions, type HotelOption } from '@/modules/ai/hotelSuggest';
import { TASTES_QUESTION_ID } from '@/modules/ai/tastes';
import { withStageTransition } from '@/modules/motion';
import { StagedSession, type StagedEvent } from '@/modules/ai/staged';
import type { DelayFn } from '@/modules/ai/scheduler';
import { daysBetween } from '@/modules/dates';
import { listModels, pickAlternativeModel, pickDefaultModel, type ModelChoice } from '@/modules/ai/models';
import {
  endDateOf,
  MAX_PROMPT_CHARS,
  MAX_REQUEST_DAYS,
  TRIP_STYLES,
  validateRequest,
  type PlanRequest,
  type RequestProblem,
  type TripStyle,
} from '@/modules/ai/prompt';
import { AiProviderError, isTransient, setDiagnosticsSink, type FallbackInfo, type RetryInfo } from '@/modules/ai/providers';
import { describeStageModels, stageModels, type StageModels } from '@/modules/ai/modelPolicy';
import { isSlowRightNow, testConnection } from '@/modules/ai/connectionTest';
import { formatDiagnostics, type CallDiagnostics } from '@/modules/ai/diagnostics';
import { buildTech, renderTestResult, setTech } from './aiPlannerTech';
import { el, field, renderPreview, setFieldError } from './aiPlannerView';
import { buildBuildingPane, buildRoutePane, renderBuildList, renderRoute, updateBuildStop } from './aiPlannerStages';
import {
  buildCitiesPane,
  buildQuestionsPane,
  chipGroup,
  readChips,
  readQuestionCard,
  renderHotelChoice,
  renderHotelFailure,
  renderHotelLoading,
  renderHotelOptions,
  renderQuestionCard,
  renderTastesCard,
  type HotelMode,
} from './aiPlannerCards';

/** Seams for tests; production uses fetch, the API client and a real navigation. */
export interface PlannerDeps {
  fetchImpl?: typeof fetch;
  importTrip?: (draft: TripDraft) => Promise<{ id: number | string }>;
  navigate?: (url: string) => void;
  /** Test seam: pauses before each automatic retry of an overloaded provider. */
  retryDelaysMs?: readonly number[];
  /** Test seam: the pause used when the provider rate-limits the stop requests. */
  delay?: DelayFn;
}

let deps: PlannerDeps = {};
export function __setPlannerDeps(next: PlannerDeps): void {
  deps = next;
}

type Pane = 'setup' | 'working' | 'questions' | 'route' | 'cities' | 'building' | 'error' | 'preview';

interface State {
  root: HTMLElement;
  focus: ModalFocusHandle;
  pane: Pane;
  run: Run | null;
  draft: TripDraft | null;
  warnings: DraftWarning[];
  window: DraftWindow | null;
  saving: boolean;
  /** Model of the last generation that failed, so "Try another model" can avoid it. */
  failedModel: string;
  /** The model list loaded from the provider ([] when not loaded). */
  models: ModelChoice[];
  /** Set by "Try another model" when a fast-stage model failed: used for questions and route from then on. */
  shortOverride: string | null;
  testAbort: AbortController | null;
  /** Models seen slow to start in this session (a connection test or a stalled request). */
  slow: Set<string>;
}

const SAVE_LABEL = 'Save and open editor';
const EXPRESS_PROMPT = 'Surprise me: a well-rounded trip with the best-known highlights.';
const DAY_CHOICES = [3, 5, 7, 10, 14] as const;
const PACE_LABEL: Record<TripStyle, string> = { relaxed: 'Relaxed', balanced: 'Balanced', packed: 'Packed' };

/** Above this many days the form warns that the answer takes longer. */
export const LONG_TRIP_DAYS = 10;

let state: State | null = null;

const PANES: Pane[] = ['setup', 'working', 'questions', 'route', 'cities', 'building', 'error', 'preview'];

function paneEl(name: Pane): HTMLElement {
  return state!.root.querySelector<HTMLElement>(`[data-pane="${name}"]`)!;
}

function show(name: Pane): void {
  if (!state) return;
  state.pane = name;
  const root = state.root;
  // The swap may run on the next frame inside a View Transition; focus moves to the new heading once it is visible.
  withStageTransition(() => {
    for (const p of PANES) {
      const node = root.querySelector<HTMLElement>(`[data-pane="${p}"]`);
      if (!node) continue;
      if (p === name) node.removeAttribute('hidden');
      else node.setAttribute('hidden', '');
    }
    root.querySelector<HTMLElement>(`[data-pane="${name}"] [data-heading]`)?.focus();
  });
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
        hint: 'Nothing was lost on your side. Open "Technical details" below to see which stage stalled and for how long. On the request form, "Test the connection" tells a slow model from a connection problem. You can also try again, ask for fewer days, or pick a faster model (a "lite", "flash" or "mini" one).',
      };
    case 'server':
      return { title: `${provider.label} had a problem`, detail: err.message, hint: 'This is on the provider side. Try again later.' };
    case 'blocked':
      return { title: 'The provider declined to answer', detail: err.message, hint: 'Rephrase the request and try again.' };
    case 'truncated':
      return { title: 'The answer was cut off', detail: err.message, hint: 'Ask for fewer days or a lighter pace and try again, or pick a model that thinks less.' };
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
  const testBtn = el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-test-connection' }, 'Test the connection');
  const testResult = el('div', { class: 'ai-test-result', id: 'ai-test-result', role: 'status', 'aria-live': 'polite' });
  const modelPlan = el('p', { class: 'ai-hint', id: 'ai-model-plan' });
  const prompt = el('textarea', { name: 'ai-prompt', rows: '3', maxlength: String(MAX_PROMPT_CHARS + 500) });
  prompt.setAttribute('placeholder', 'e.g. A food and temples trip around Kyoto and Osaka with one quiet day');
  const start = el('input', { type: 'date', name: 'ai-start', min: todayIso() });
  const days = el('input', { type: 'number', name: 'ai-days', min: '1', max: String(MAX_REQUEST_DAYS), step: '1', inputmode: 'numeric' });
  days.value = '5';
  const dayChips = chipGroup({
    name: 'ai-days-chip',
    multi: false,
    options: DAY_CHOICES.map((n) => `${n} days`),
    selected: ['5 days'],
    labelledBy: 'ai-days-chips-label',
    onChange: () => {
      const picked = readChips(dayChips)[0];
      if (picked) days.value = String(parseInt(picked, 10));
      daysHint();
    },
  });
  const daysHint = (): void => {
    const hint = document.getElementById('ai-days-hint');
    if (!hint) return;
    const n = Number(days.value);
    if (n > LONG_TRIP_DAYS) {
      hint.textContent = `Trips of more than ${LONG_TRIP_DAYS} days are drafted stop by stop. You see the route first and each stop as it is finished, and you can cancel at any time.`;
      hint.removeAttribute('hidden');
    } else {
      hint.textContent = '';
      hint.setAttribute('hidden', '');
    }
  };
  days.addEventListener('input', () => {
    // The chips follow the number typed in "More options".
    for (const i of Array.from(dayChips.querySelectorAll<HTMLInputElement>('input'))) i.checked = parseInt(i.value, 10) === Number(days.value);
    daysHint();
  });
  const paceChips = chipGroup({
    name: 'ai-pace',
    multi: false,
    options: TRIP_STYLES.map((s) => PACE_LABEL[s]),
    selected: [PACE_LABEL.balanced],
    labelledBy: 'ai-pace-chips-label',
  });

  const keyHint = el('p', { class: 'ai-hint', id: 'ai-key-note' });
  const keyLink = el('a', { href: '#', target: '_blank', rel: 'noopener noreferrer' }, 'Get a key');
  const costNote = el('span', {});
  keyHint.append(keyLink, ' ', costNote);
  const syncProvider = (): void => {
    const p = providerById(provider.value) ?? AI_PROVIDERS[0]!;
    keyLink.setAttribute('href', p.keyPageUrl);
    keyLink.textContent = `Get a key from ${p.label}`;
    costNote.textContent = p.costNote;
    model.setAttribute('placeholder', `${p.fastModel} (fast, default)`);
    // A list belongs to one provider and one key: forget it when either changes.
    modelList.replaceChildren();
    modelListGroup.setAttribute('hidden', '');
    modelStatus.textContent = '';
    testResult.replaceChildren();
    if (state) {
      state.models = [];
      state.shortOverride = null;
    }
    refreshModelPlan();
  };
  provider.addEventListener('change', syncProvider);
  syncProvider();
  key.addEventListener('input', () => {
    modelList.replaceChildren();
    modelListGroup.setAttribute('hidden', '');
    if (state) state.models = [];
    refreshModelPlan();
  });
  loadBtn.addEventListener('click', () => void loadModels());
  testBtn.addEventListener('click', () => void runConnectionTest());
  modelList.addEventListener('change', () => {
    model.value = modelList.value;
    refreshModelPlan();
  });
  model.addEventListener('input', () => {
    const i = Array.from(modelList.options).findIndex((o) => o.value === model.value.trim());
    modelList.selectedIndex = i;
    refreshModelPlan();
  });

  const form = el('form', { id: 'ai-setup-form', novalidate: true });
  const more = el(
    'details',
    { class: 'ai-more', id: 'ai-more' },
    el('summary', {}, 'AI provider, key and dates'),
    el(
      'p',
      { class: 'ai-privacy' },
      'Your key stays in this tab\'s memory. It is sent only to the provider you pick below, never to TravelMap, and it is forgotten when you reload or close the page. ' +
        'Use a key with a spending limit. TravelMap does not provide or pay for any AI.',
    ),
    field({ id: 'ai-provider', label: 'AI provider', control: provider }),
    field({ id: 'ai-key', label: 'Your API key', control: key }),
    keyHint,
    field({ id: 'ai-model', label: 'Model for details (optional)', control: model, hint: 'The days of each stop. Leave empty to use the fast model. Questions and the route always use the fast model. Model names change: enter your key and load the list, or type a name.' }),
    modelPlan,
    el('div', { class: 'form-actions' }, loadBtn, testBtn),
    modelStatus,
    testResult,
    modelListGroup,
    el('div', { class: 'form-row' }, field({ id: 'ai-start', label: 'First day', control: start }), field({ id: 'ai-days', label: `Number of days (1 to ${MAX_REQUEST_DAYS})`, control: days })),
  );
  if (getAiKey() === '') more.setAttribute('open', '');
  form.append(
    field({ id: 'ai-prompt', label: 'What kind of trip do you want?', control: prompt, hint: `Up to ${MAX_PROMPT_CHARS} characters. Only this text is sent to the provider.` }),
    el('div', { class: 'ai-chip-row' }, el('p', { class: 'ai-chip-label', id: 'ai-days-chips-label' }, 'Days'), dayChips),
    el('div', { class: 'ai-chip-row' }, el('p', { class: 'ai-chip-label', id: 'ai-pace-chips-label' }, 'Pace'), paceChips),
    el('p', { class: 'ai-hint', id: 'ai-days-hint', role: 'status', hidden: true }),
    more,
    el('p', { class: 'field-error', id: 'ai-setup-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions ai-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-cancel' }, 'Cancel'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-express' }, 'Surprise me'),
      el('button', { type: 'submit', class: 'btn btn-primary', id: 'ai-generate' }, 'Plan my trip'),
    ),
  );

  return el(
    'section',
    { 'data-pane': 'setup' },
    el('h2', { id: 'ai-title', tabindex: '-1', 'data-heading': true }, 'Plan with AI'),
    el('p', { class: 'ai-hint ai-lead' }, 'Describe the trip in a sentence. Then answer a few quick questions, or press Surprise me to skip them all.'),
    form,
  );
}

function buildWorking(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'working', hidden: true, 'aria-busy': 'true' },
    el('h2', { tabindex: '-1', 'data-heading': true }, 'Drafting your trip'),
    el('p', { id: 'ai-working-text', role: 'status', 'aria-live': 'polite' }, 'Planning the route...'),
    el('progress', { 'aria-label': 'Waiting for the provider' }),
    el(
      'div',
      { class: 'form-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-stop' }, 'Cancel'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-working-skip', hidden: true }, 'Skip questions'),
    ),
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
    buildTech('ai-error'),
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
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-preview-title', class: 'ai-question' }, 'Your trip is ready'),
    el('div', { id: 'ai-preview-body' }),
    el('p', { class: 'field-error', id: 'ai-save-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions', id: 'ai-preview-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-discard' }, 'Discard draft'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-edit-request' }, 'Change the request'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-save' }, SAVE_LABEL),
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

function paceValue(): TripStyle {
  const label = readChips(document.getElementById('ai-setup-form')!).find((l) => TRIP_STYLES.some((s) => PACE_LABEL[s] === l));
  return TRIP_STYLES.find((s) => PACE_LABEL[s] === label) ?? 'balanced';
}

function readRequest(): { provider: AiProvider; model: string; request: PlanRequest } {
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
  return {
    provider: providerById(val('ai-provider')) ?? AI_PROVIDERS[0]!,
    model: val('ai-model').trim(),
    request: {
      prompt: val('ai-prompt'),
      days: Number(val('ai-days')),
      style: paceValue(),
      startDate: val('ai-start'),
    },
  };
}

const FIELD_ID: Record<RequestProblem['field'], string> = { prompt: 'ai-prompt', days: 'ai-days', startDate: 'ai-start', style: 'ai-pace-chips-label' };

function showSetupErrors(problems: RequestProblem[], keyMissing: boolean): boolean {
  for (const id of ['ai-key', 'ai-prompt', 'ai-days', 'ai-start']) setFieldError(id, null);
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
  if (first && first !== 'ai-prompt') document.getElementById('ai-more')?.setAttribute('open', '');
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
  setTech('ai-error', techText());
  show('error');
}

/** The recorded provider calls of this run (the latest few), as plain text; '' when there are none. */
function techText(): string {
  const log = state?.run?.diag ?? [];
  return formatDiagnostics(log.slice(-6));
}

/** Words for the live region when the fast model is tried after a stall. */
function fallbackWords(info: FallbackInfo): string {
  return info.reason === 'no-first-byte' ? `The model did not answer in time. Trying ${info.to}.` : `The model is overloaded. Trying ${info.to}.`;
}

/** One generation attempt, from the request to the assembled draft. Replaced by the next "Generate". */
interface Run {
  provider: AiProvider;
  model: string;
  request: PlanRequest;
  window: DraftWindow;
  abort: AbortController;
  cancelled: boolean;
  /** Stage 0: the questions asked and the preferences block made from the answers ('' = none). */
  questions: Question[];
  preferences: string;
  carousel: QuestionCarousel | null;
  /** Tastes from the general question; they pre-fill the first per-city card. */
  globalTastes: string[];
  /** Express ("Surprise me"): no question of any kind. */
  express: boolean;
  plan: CityPlan | null;
  cityView: CityView | null;
  hotelAbort: AbortController | null;
  skipQuestions: AbortController | null;
  /** Stage 1: the route as the AI gave it last, and as the person edited it. */
  original: Outline | null;
  outline: Outline | null;
  adjustments: number;
  /** Stops whose edited dates were refused: they block "Looks good". */
  invalidStops: Set<number>;
  session: StagedSession | null;
  /** Which model each stage uses in this run. */
  models: StageModels;
  /** Provider calls of this run that failed or needed a second attempt, for "Technical details". */
  diag: CallDiagnostics[];
}

/** What the card of the current per-city step holds. */
interface CityView {
  mode: HotelMode | null;
  typed: string;
  options: HotelOption[] | null;
  picked: HotelOption | null;
  loading: boolean;
}

let lastPreferences = '';

function sayIn(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node && node.textContent !== text) node.textContent = text;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What to show when a stop failed, in words. */
function failureWords(provider: AiProvider): (err: Error) => string {
  return (err) => {
    const t = describeError(err, provider);
    return [t.title, t.detail].filter(Boolean).join(': ');
  };
}

function setBusy(text: string, canSkipQuestions = false): void {
  sayIn('ai-working-text', text);
  const skip = document.getElementById('ai-working-skip')!;
  if (canSkipQuestions) skip.removeAttribute('hidden');
  else skip.setAttribute('hidden', '');
}

/** Back to the request form and forget the run: the person cancelled. */
function cancelRun(): void {
  const run = state?.run;
  if (!run) return;
  run.cancelled = true;
  run.abort.abort();
  run.session?.cancel();
  state!.run = null;
  show('setup');
}

function runIsLive(run: Run): boolean {
  return state?.run === run && !run.cancelled;
}

async function generate(opts: { reuseQuestions?: boolean; express?: boolean } = {}): Promise<void> {
  if (!state || state.pane === 'working' || state.pane === 'building') return;
  const promptEl = document.getElementById('ai-prompt') as HTMLTextAreaElement;
  if (opts.express && promptEl.value.trim() === '') promptEl.value = EXPRESS_PROMPT;
  const parsed = readRequest();
  const key = (document.getElementById('ai-key') as HTMLInputElement).value.trim();
  const problems = validateRequest(parsed.request);
  if (showSetupErrors(problems, key === '')) return;

  setAiKey(key);
  state.run?.abort.abort();
  const run: Run = {
    provider: parsed.provider,
    model: parsed.model,
    request: parsed.request,
    window: { start: parsed.request.startDate, end: endDateOf(parsed.request.startDate, parsed.request.days) },
    abort: new AbortController(),
    cancelled: false,
    questions: [],
    preferences: opts.reuseQuestions ? lastPreferences : '',
    carousel: null,
    globalTastes: [],
    express: opts.express === true,
    plan: null,
    cityView: null,
    hotelAbort: null,
    skipQuestions: null,
    original: null,
    outline: null,
    adjustments: 0,
    invalidStops: new Set(),
    session: null,
    models: runModels(parsed.provider, parsed.model),
    diag: [],
  };
  state.run = run;
  state.window = run.window;
  show('working');

  if (opts.reuseQuestions || opts.express) {
    await runOutline(run, '');
    return;
  }
  setBusy('Preparing a few questions about your trip...', true);
  const q = new AbortController();
  run.skipQuestions = q;
  const onParent = (): void => q.abort();
  run.abort.signal.addEventListener('abort', onParent, { once: true });
  let notice = '';
  try {
    const res = await requestQuestions({ provider: run.provider, apiKey: getAiKey(), model: run.models.questions, request: run.request, signal: q.signal, fetchImpl: deps.fetchImpl });
    if (!runIsLive(run)) return;
    if (res.ok) {
      run.questions = withTastesQuestion(res.questions);
      showQuestions(run);
      return;
    }
    notice = `Questions skipped: ${res.reason}. `;
  } catch (err) {
    if (!runIsLive(run)) return;
    if (!(err instanceof AiProviderError && err.kind === 'aborted')) throw err;
    notice = 'Questions skipped. ';
  } finally {
    run.abort.signal.removeEventListener('abort', onParent);
    run.skipQuestions = null;
  }
  await runOutline(run, notice);
}

// ---- one question per screen -----------------------------------------------

function showQuestions(run: Run): void {
  run.carousel = new QuestionCarousel(run.questions);
  renderCurrentQuestion(run);
  show('questions');
}

function renderCurrentQuestion(run: Run): void {
  const c = run.carousel;
  if (!c) return;
  const q = c.current;
  if (!q) {
    finishQuestions(run);
    return;
  }
  const { n, of } = c.position;
  const step = `Question ${n} of ${of}`;
  renderQuestionCard(document.getElementById('ai-questions-fields')!, q, c.answerOf(q.id));
  document.getElementById('ai-questions-title')!.textContent = q.text;
  sayIn('ai-questions-step', step);
  document.getElementById('ai-questions-meter')!.style.setProperty('--ai-progress', String(n / of));
  sayIn('ai-questions-status', `${step}. ${q.text}`);
  document.getElementById('ai-q-back')!.toggleAttribute('hidden', !c.canGoBack);
  if (state?.pane === 'questions') document.getElementById('ai-questions-title')!.focus();
}

function readCurrentQuestion(run: Run): void {
  const c = run.carousel;
  const q = c?.current;
  if (c && q) c.answer(readQuestionCard(document.getElementById('ai-questions-fields')!, q));
}

function finishQuestions(run: Run): void {
  const answers = run.carousel?.result() ?? {};
  run.preferences = preferencesBlock(run.questions, answers);
  run.globalTastes = answers[TASTES_QUESTION_ID] ?? [];
  void runOutline(run, '');
}

async function runOutline(run: Run, notice: string, adjustNote?: string): Promise<void> {
  if (!runIsLive(run)) return;
  const adjusting = adjustNote !== undefined;
  show('working');
  setBusy(`${notice}${adjusting ? 'Asking the AI to adjust the route...' : 'Planning the route...'}`);
  const onFallback = (info: FallbackInfo): void => {
    if (info.reason === 'no-first-byte') markSlow(info.from);
    sayIn('ai-working-text', fallbackWords(info));
  };
  const onRetry = (info: RetryInfo): void => {
    const secs = Math.max(1, Math.round(info.delayMs / 1000));
    sayIn('ai-working-text', `The provider is busy. Retrying in ${plural(secs, 'second', 'seconds')} (retry ${info.retry} of ${info.of})...`);
  };
  try {
    const res = await requestOutline({
      provider: run.provider,
      apiKey: getAiKey(),
      model: adjusting ? run.models.adjust : run.models.route,
      fallbackModels: run.models.fallbackFor(adjusting ? run.models.adjust : run.models.route),
      onFallback,
      request: run.request,
      preferences: run.preferences,
      adjust: adjusting && run.outline ? { current: run.outline, note: adjustNote } : undefined,
      signal: run.abort.signal,
      fetchImpl: deps.fetchImpl,
      onRetry,
      retryDelaysMs: deps.retryDelaysMs,
    });
    if (!runIsLive(run)) return;
    if (!res.ok) {
      if (adjusting) {
        showRoute(run);
        showRouteError(`The AI's adjusted route failed the checks (${res.errors[0] ?? 'unknown reason'}). Your route is unchanged; edit it yourself or try again.`);
        return;
      }
      showFailure('The route was not usable', 'The AI answered, but its route failed the checks below. Nothing was saved.', 'Try again (answers differ each time), ask for fewer days, or pick another model.', res.errors);
      return;
    }
    run.original = run.outline ? carryNotes(run.outline, res.outline) : res.outline;
    run.outline = run.original;
    if (adjusting) {
      run.adjustments += 1;
      (document.getElementById('ai-route-note') as HTMLTextAreaElement).value = '';
    }
    lastPreferences = run.preferences;
    showRoute(run);
    sayIn('ai-route-status', adjusting ? `The AI adjusted the route. ${run.adjustments} of ${MAX_ADJUSTMENTS} adjustments used.` : `Route ready: ${plural(run.outline.stops.length, 'stop', 'stops')}.`);
  } catch (err) {
    if (!runIsLive(run)) return;
    if (err instanceof AiProviderError && err.kind === 'aborted') {
      cancelRun();
      return;
    }
    const t = describeError(err, run.provider);
    if (adjusting) {
      showRoute(run);
      showRouteError(`${[t.title, t.detail].filter(Boolean).join(': ')}. Your route is unchanged.`);
      return;
    }
    state!.failedModel = run.models.route;
    showFailure(t.title, t.detail, t.hint, [], err instanceof AiProviderError && err.kind === 'model_unavailable', err instanceof AiProviderError && isTransient(err));
  }
}

// ---- route checkpoint -------------------------------------------------------

function showRouteError(message: string | null): void {
  const node = document.getElementById('ai-route-error')!;
  node.textContent = message ?? '';
  node.toggleAttribute('hidden', !message);
}

function refreshRouteControls(run: Run): void {
  const note = (document.getElementById('ai-route-note') as HTMLTextAreaElement).value.trim();
  const adjust = document.getElementById('ai-route-adjust') as HTMLButtonElement;
  const changed = run.original && run.outline ? routeChanged(run.original, run.outline) : false;
  const out = run.adjustments >= MAX_ADJUSTMENTS;
  adjust.disabled = out || (!changed && note === '');
  document.getElementById('ai-route-adjust-hint')!.textContent = out
    ? `You have used both route adjustments (${MAX_ADJUSTMENTS} of ${MAX_ADJUSTMENTS}). Edit the route yourself or continue.`
    : `Asking the AI to adjust is available after you change the route or write a note (${plural(MAX_ADJUSTMENTS - run.adjustments, 'adjustment', 'adjustments')} left).`;
}

function showRoute(run: Run): void {
  if (!run.outline) return;
  const o = run.outline;
  run.invalidStops.clear();
  showRouteError(null);
  const days = daysBetween(run.window.start, run.window.end);
  sayIn('ai-route-summary', `${o.name}. ${plural(o.stops.length, 'stop', 'stops')}, ${run.window.start} to ${run.window.end}${days !== null ? ` (${plural(days + 1, 'day', 'days')})` : ''}.`);
  renderRoute(document.getElementById('ai-route-list')!, o, {
    onRemove: (i) => {
      const r = removeStop(run.outline!, i);
      if (!r.ok) {
        showRouteError(r.message);
        return;
      }
      const gone = run.outline!.stops[i]!.city_name;
      run.outline = r.outline;
      showRoute(run);
      sayIn('ai-route-status', `Removed ${gone}. ${plural(r.outline.stops.length, 'stop', 'stops')} left.`);
      document.getElementById('ai-route-title')?.focus();
    },
    onDates: (i, start, end) => {
      const r = setStopDates(run.outline!, i, start, end, run.window);
      if (!r.ok) {
        run.invalidStops.add(i);
        return r.message;
      }
      run.invalidStops.delete(i);
      const reordered = r.outline.stops.some((s, k) => s.city_name !== run.outline!.stops[k]!.city_name);
      run.outline = r.outline;
      if (reordered) {
        showRoute(run);
        sayIn('ai-route-status', 'Dates changed. The stops are listed in date order.');
      } else {
        refreshRouteControls(run);
      }
      return null;
    },
    onNote: (i, note) => {
      run.outline = setStopNote(run.outline!, i, note);
    },
  });
  refreshRouteControls(run);
  show('route');
}

async function adjustRoute(): Promise<void> {
  const run = state?.run;
  if (!run || !run.outline || run.adjustments >= MAX_ADJUSTMENTS) return;
  if (run.invalidStops.size > 0) {
    showRouteError('Fix the dates marked with an error first.');
    return;
  }
  const note = cleanText((document.getElementById('ai-route-note') as HTMLTextAreaElement).value, MAX_ROUTE_NOTE_CHARS);
  await runOutline(run, '', note || 'Please adjust the route to match my edits.');
}

function draftDetails(): void {
  const run = state?.run;
  if (!run || !run.outline) return;
  if (run.invalidStops.size > 0) {
    showRouteError('Fix the dates marked with an error before you continue.');
    return;
  }
  if ((document.getElementById('ai-route-note') as HTMLTextAreaElement).value.trim() !== '') {
    showRouteError('You wrote a note about the route. Press "Ask the AI to adjust the route" to use it, or clear the note, then continue.');
    return;
  }
  showRouteError(null);
  const session = new StagedSession({
    provider: run.provider,
    apiKey: getAiKey(),
    model: run.models.details,
    fallbackModels: run.models.fallbackFor(run.models.details),
    request: run.request,
    outline: run.outline,
    window: run.window,
    preferences: run.preferences,
    signal: run.abort.signal,
    fetchImpl: deps.fetchImpl,
    retryDelaysMs: deps.retryDelaysMs,
    delay: deps.delay,
    onChange: (e) => onStagedEvent(run, e),
  });
  run.session = session;
  renderBuildList(document.getElementById('ai-build-list')!, session.stops, {
    onRetry: (i) => {
      if (session.retryStop(i)) afterAction(i);
    },
    onSkip: (i) => {
      if (session.skipStop(i)) afterAction(i);
    },
  });
  refreshBuild(run);
  sayIn('ai-build-detail', '');
  if (run.express) {
    // Surprise me: no question of any kind, every stop starts at once.
    show('building');
    session.start();
    return;
  }
  // The stops are drafted in the background while the person answers a short card per city: a stop is queued
  // as soon as its tastes are answered or skipped; the hotel never holds a draft back.
  run.plan = new CityPlan(session, run.globalTastes);
  run.cityView = null;
  show('cities');
  renderCityStep(run);
}

// ---- per-city mini questions ------------------------------------------------

const cityCard = (): HTMLElement => document.getElementById('ai-cities-card')!;

function setCitiesError(message: string | null): void {
  const node = document.getElementById('ai-cities-error')!;
  node.textContent = message ?? '';
  node.toggleAttribute('hidden', !message);
}

function refreshCitiesBackground(run: Run): void {
  const s = run.session;
  const node = document.getElementById('ai-cities-bg');
  if (!s || !node) return;
  const started = s.stops.filter((x) => x.released).length;
  node.textContent = started === 0 ? '' : `Drafting in the background: ${s.doneCount} of ${s.stops.length} stops finished.`;
}

function renderCityStep(run: Run): void {
  const plan = run.plan;
  const step = plan?.step;
  const pos = plan?.position;
  if (!plan || !step || !pos) {
    afterCities(run);
    return;
  }
  setCitiesError(null);
  const card = cityCard();
  const next = document.getElementById('ai-cities-next') as HTMLButtonElement;
  next.disabled = false;
  const stepText = `Stop ${pos.n} of ${pos.of}: ${pos.city}`;
  sayIn('ai-cities-step', stepText);
  const finishing = step.kind === 'hotel' && step.stop === pos.of - 1;
  next.textContent = finishing ? 'Finish' : 'Next';
  document.getElementById('ai-cities-meter')!.style.setProperty('--ai-progress', String((step.stop * 2 + (step.kind === 'hotel' ? 2 : 1)) / (pos.of * 2)));
  const title = document.getElementById('ai-cities-title')!;
  if (step.kind === 'tastes') {
    title.textContent = `What do you want more of in ${pos.city}?`;
    renderTastesCard(card, run.globalTastes);
    document.getElementById('ai-cities-skip')!.textContent = 'Skip';
  } else {
    title.textContent = `Do you have a hotel in mind for ${pos.city}?`;
    run.cityView = { mode: null, typed: '', options: null, picked: null, loading: false };
    renderHotelStep(run);
  }
  sayIn('ai-cities-status', `${stepText}. ${title.textContent}`);
  refreshCitiesBackground(run);
  if (state?.pane === 'cities') title.focus();
}

function renderHotelStep(run: Run): void {
  const v = run.cityView;
  if (!v) return;
  const card = cityCard();
  setCitiesError(null);
  (document.getElementById('ai-cities-next') as HTMLButtonElement).disabled = v.loading;
  if (v.loading) {
    renderHotelLoading(card);
    return;
  }
  if (v.mode === 'suggest' && v.options) {
    renderHotelOptions(
      card,
      v.options,
      (o) => {
        v.picked = o;
        (document.getElementById('ai-cities-next') as HTMLButtonElement).disabled = false;
      },
      () => {
        v.options = null;
        v.picked = null;
        renderHotelStep(run);
      },
    );
    (document.getElementById('ai-cities-next') as HTMLButtonElement).disabled = v.picked === null;
    document.getElementById('ai-cities-next')!.textContent = 'Use this hotel';
    return;
  }
  renderHotelChoice(card, v.mode, v.typed, (m) => {
    v.mode = m;
  });
  const typed = card.querySelector<HTMLInputElement>('#ai-hotel-name');
  typed?.addEventListener('input', () => {
    v.typed = typed.value;
  });
}

/** Submit the card on screen (Next / Enter). */
function submitCity(run: Run): void {
  const plan = run.plan;
  const step = plan?.step;
  if (!plan || !step) return;
  if (step.kind === 'tastes') {
    plan.answerTastes(readChips(cityCard()));
    refreshAfterCity(run);
    return;
  }
  const v = run.cityView;
  if (!v) return;
  if (v.mode === 'have') {
    const name = cleanText(v.typed, 120);
    if (!name) {
      setCitiesError('Type the hotel name, or choose Later.');
      cityCard().querySelector<HTMLElement>('#ai-hotel-name')?.focus();
      return;
    }
    plan.answerHotel({ name, lat: null, lng: null });
  } else if (v.mode === 'suggest') {
    if (!v.options) {
      void suggestHotels(run);
      return;
    }
    if (!v.picked) {
      setCitiesError('Choose one of the options, or go back to the choices.');
      return;
    }
    plan.answerHotel({ name: v.picked.name, lat: null, lng: null });
  } else if (v.mode === 'later') {
    plan.answerHotel(null);
  } else {
    setCitiesError('Choose one option, or press Skip.');
    return;
  }
  refreshAfterCity(run);
}

function refreshAfterCity(run: Run): void {
  const s = run.session;
  if (s) for (const st of s.stops) updateBuildStop(document.getElementById('ai-build-list')!, st, failureWords(run.provider));
  renderCityStep(run);
}

async function suggestHotels(run: Run): Promise<void> {
  const step = run.plan?.step;
  const v = run.cityView;
  const session = run.session;
  if (!step || !v || !session) return;
  const stop = session.stops[step.stop]!;
  v.loading = true;
  renderHotelStep(run);
  sayIn('ai-cities-status', `Looking for places to stay in ${stop.stop.city_name}.`);
  const abort = new AbortController();
  run.hotelAbort = abort;
  const onParent = (): void => abort.abort();
  run.abort.signal.addEventListener('abort', onParent, { once: true });
  try {
    const res = await requestHotelOptions({
      provider: run.provider,
      apiKey: getAiKey(),
      model: run.models.route,
      fallbackModels: run.models.fallbackFor(run.models.route),
      onFallback: (info) => {
        if (info.reason === 'no-first-byte') markSlow(info.from);
      },
      request: run.request,
      stop: stop.stop,
      tastes: stop.tastes,
      signal: abort.signal,
      fetchImpl: deps.fetchImpl,
      retryDelaysMs: deps.retryDelaysMs,
    });
    if (!runIsLive(run) || run.cityView !== v || run.hotelAbort !== abort) return;
    v.loading = false;
    if (res.ok) {
      v.options = res.options;
      v.picked = null;
      renderHotelStep(run);
      sayIn('ai-cities-status', `${plural(res.options.length, 'suggestion', 'suggestions')} for ${stop.stop.city_name}. Choose one.`);
      cityCard().querySelector<HTMLElement>('input.ai-chip-input')?.focus();
    } else {
      renderHotelFailure(
        cityCard(),
        res.reason,
        () => void suggestHotels(run),
        () => {
          v.options = null;
          renderHotelStep(run);
        },
      );
      (document.getElementById('ai-cities-next') as HTMLButtonElement).disabled = true;
    }
  } catch (err) {
    if (!(err instanceof AiProviderError && err.kind === 'aborted')) throw err;
  } finally {
    run.abort.signal.removeEventListener('abort', onParent);
    if (run.hotelAbort === abort) run.hotelAbort = null;
  }
}

/** The questions are over (answered, skipped or "Skip all"): wait for the drafts in the building view. */
function afterCities(run: Run): void {
  run.hotelAbort?.abort();
  run.plan = null;
  run.cityView = null;
  const s = run.session;
  if (!s || !runIsLive(run)) return;
  if (s.complete) {
    finalize(run);
    return;
  }
  refreshBuild(run);
  show('building');
}

/** Keep keyboard focus on the stop whose button was just pressed (the button itself is now hidden). */
function afterAction(index: number): void {
  document.querySelector<HTMLElement>(`#ai-build-list li[data-stop="${index}"]`)?.focus();
}

function refreshBuild(run: Run): void {
  const s = run.session;
  if (!s) return;
  const total = s.stops.length;
  const drafting = s.stops.filter((x) => x.status === 'drafting');
  const failed = s.stops.filter((x) => x.status === 'failed');
  const waiting = s.stops.filter((x) => x.status === 'waiting');
  let text: string;
  if (drafting.length > 0) text = `Drafting ${drafting.map((x) => `${x.stop.city_name} (${x.index + 1} of ${total})`).join(' and ')}`;
  else if (waiting.length > 0) text = 'Waiting for the provider before the next stop';
  else if (failed.length > 0) text = `${plural(failed.length, 'stop needs', 'stops need')} your decision: retry or skip`;
  else text = 'Putting the trip together';
  sayIn('ai-build-status', text);
  const progress = document.getElementById('ai-build-progress') as HTMLProgressElement;
  progress.max = total;
  progress.value = s.doneCount;
  progress.setAttribute('aria-valuetext', `${s.doneCount} of ${total} stops done`);
  document.getElementById('ai-build-use')!.toggleAttribute('hidden', !s.canUseWhatIHave);
}

function onStagedEvent(run: Run, e: StagedEvent): void {
  if (!runIsLive(run) || !run.session) return;
  const s = run.session;
  const list = document.getElementById('ai-build-list')!;
  if (e.type === 'stop') {
    const st = s.stops[e.index]!;
    updateBuildStop(list, st, failureWords(run.provider));
    refreshBuild(run);
    refreshCitiesBackground(run);
    if (e.to === 'done') sayIn('ai-build-announce', `${st.stop.city_name} is done. ${s.doneCount} of ${s.stops.length} stops finished.`);
    else if (e.to === 'failed') {
      sayIn('ai-build-announce', `${st.stop.city_name} failed. You can retry this stop or skip it.`);
      setTech('ai-build', techText());
    }
    if (e.to === 'drafting') sayIn('ai-build-detail', '');
  } else if (e.type === 'retry') {
    const secs = Math.max(1, Math.round(e.info.delayMs / 1000));
    const city = s.stops[e.index]!.stop.city_name;
    sayIn(
      'ai-build-detail',
      s.serialized
        ? `The provider limits requests, so stops are drafted one at a time. ${city}: retrying in ${plural(secs, 'second', 'seconds')} (retry ${e.info.retry} of ${e.info.of}).`
        : `The provider is busy. ${city}: retrying in ${plural(secs, 'second', 'seconds')} (retry ${e.info.retry} of ${e.info.of}).`,
    );
  } else if (e.type === 'fallback') {
    if (e.info.reason === 'no-first-byte') markSlow(e.info.from);
    sayIn('ai-build-detail', `${s.stops[e.index]!.stop.city_name}: ${fallbackWords(e.info)}`);
  } else if (e.type === 'fatal') {
    const t = describeError(e.error, run.provider);
    state!.failedModel = run.models.details;
    showFailure(t.title, t.detail, t.hint, [], e.error.kind === 'model_unavailable', false);
  } else if (run.plan) {
    // Still answering the city questions: the drafts that are done wait for the person; nothing to announce.
    refreshCitiesBackground(run);
  } else if (s.complete) {
    finalize(run);
  } else if (s.doneCount === 0 && !s.busy && s.stops.every((x) => x.status === 'skipped')) {
    showFailure('No stop was drafted', 'Every stop was skipped, so there is nothing to build a trip from.', 'Go back to the request and try again.');
  } else {
    refreshBuild(run);
    sayIn('ai-build-announce', 'Drafting paused: some stops need your decision. Retry or skip them, or use what you have.');
  }
}

function finalize(run: Run): void {
  const s = run.session;
  if (!s || !runIsLive(run)) return;
  const res = s.assemble();
  if (!res.ok) {
    showFailure('The assembled trip was not usable', 'The stops were drafted, but the whole trip failed the final checks below. Nothing was saved.', 'Go back to the request and try again, or ask for fewer days.', res.errors);
    return;
  }
  state!.draft = res.draft;
  state!.warnings = res.warnings;
  renderPreviewPane();
  show('preview');
}

const SLOW_MARK = ' (slow right now)';
const slowLabel = (id: string, label: string): string => (state?.slow.has(id) && !label.endsWith(SLOW_MARK) ? label + SLOW_MARK : label);

/** Remember that a model was slow to start and say so in the models list and the plan line. */
function markSlow(id: string): void {
  if (!state) return;
  state.slow.add(id);
  const select = document.getElementById('ai-model-list') as HTMLSelectElement | null;
  for (const o of Array.from(select?.options ?? [])) if (o.value === id) o.textContent = slowLabel(id, o.textContent ?? id);
  refreshModelPlan();
}

/** Which model each stage uses for the model the person typed (or none), the loaded list and any override. */
function runModels(provider: AiProvider, typed: string): StageModels {
  const m = stageModels(provider, typed, state?.models ?? []);
  const o = state?.shortOverride;
  if (!o) return m;
  return { ...m, questions: o, route: o, adjust: o, details: typed.trim() || o, fallbackFor: (model) => [o, ...m.fallbackFor(model)].filter((id, i, a) => id !== model && a.indexOf(id) === i) };
}

/** The form line that says which model each stage will use. */
function refreshModelPlan(): void {
  const node = document.getElementById('ai-model-plan');
  if (!node) return;
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
  const provider = providerById(val('ai-provider')) ?? AI_PROVIDERS[0]!;
  const m = runModels(provider, val('ai-model'));
  const slow = [m.questions, m.details].filter((id, i, a) => state?.slow.has(id) && a.indexOf(id) === i);
  node.textContent = describeStageModels(m) + (slow.length > 0 ? ` ${slow.join(' and ')} ${slow.length > 1 ? 'were' : 'was'} slow to start earlier.` : '');
}

/** "Test the connection": a one-word prompt through the streaming and the plain endpoint, then the verdict. */
async function runConnectionTest(): Promise<void> {
  if (!state || state.testAbort) return;
  const val = (id: string): string => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement).value;
  const provider = providerById(val('ai-provider')) ?? AI_PROVIDERS[0]!;
  const keyValue = val('ai-key').trim();
  const box = document.getElementById('ai-test-result')!;
  const btn = document.getElementById('ai-test-connection') as HTMLButtonElement;
  setFieldError('ai-key', null);
  if (keyValue === '') {
    setFieldError('ai-key', 'Paste your API key first; the test sends one short message with it.');
    document.getElementById('ai-key')?.focus();
    return;
  }
  const model = runModels(provider, val('ai-model')).details;
  const abort = new AbortController();
  state.testAbort = abort;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  box.replaceChildren(el('p', {}, `Testing ${model}: streaming request...`));
  try {
    const r = await testConnection({
      provider,
      apiKey: keyValue,
      model,
      signal: abort.signal,
      fetchImpl: deps.fetchImpl,
      onStep: (step) => {
        if (step === 'non-stream' && state?.testAbort === abort) box.replaceChildren(el('p', {}, `Testing ${model}: non-streaming request...`));
      },
    });
    if (!state || state.testAbort !== abort) return;
    if (isSlowRightNow(r.stream) || isSlowRightNow(r.plain)) markSlow(model);
    renderTestResult(box, r);
  } catch (err) {
    if (!state || state.testAbort !== abort) return;
    if (err instanceof AiProviderError && err.kind === 'aborted') box.replaceChildren(el('p', {}, 'Test cancelled.'));
    else box.replaceChildren(el('p', {}, 'The test could not run. Try again.'));
  } finally {
    if (state?.testAbort === abort) {
      state.testAbort = null;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
  }
}

let loadingModels: AbortController | null = null;

/** Fill the model select from a provider list and select (and type into the model field) `chosen`. */
function applyModelList(models: readonly ModelChoice[], chosen: string): string {
  if (state) state.models = [...models];
  const select = document.getElementById('ai-model-list') as HTMLSelectElement;
  select.replaceChildren(...models.map((m) => el('option', { value: m.id }, slowLabel(m.id, m.label))));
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
    // The model that failed may be the one the short stages use: then they move to the alternative too.
    if (state.run && failed === state.run.models.route) state.shortOverride = alt;
    refreshModelPlan();
    document.getElementById('ai-model-status')!.textContent = `${models.length} ${models.length === 1 ? 'model' : 'models'} available. Selected: ${alt}.`;
    void generate({ reuseQuestions: true });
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
    refreshModelPlan();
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
    btn.textContent = SAVE_LABEL;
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
  if (state.run) {
    state.run.cancelled = true;
    state.run.abort.abort();
    state.run.session?.cancel();
  }
  loadingModels?.abort();
  loadingModels = null;
  state.testAbort?.abort();
  setDiagnosticsSink(null);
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

  const modal = el('div', { class: 'modal ai-modal' }, buildSetup(), buildWorking(), buildQuestionsPane(), buildRoutePane(), buildCitiesPane(), buildBuildingPane(), buildError(), buildPreview());
  const root = el('div', { class: 'overlay', id: 'ai-planner-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ai-title' }, modal);
  document.body.append(root);

  const focus = engageModalFocus({
    modal: root,
    initialFocus: () => document.getElementById('ai-provider'),
    inertTargets: () => [document.querySelector('.container')],
    // Escape never throws a draft away or drops a save in flight; while waiting it cancels the request.
    canClose: () => state !== null && !state.saving && state.pane !== 'preview',
    requestClose: () => {
      // While the AI is working, or at a question or the route, Escape steps back to the request; it never closes with work in flight.
      if (state && ['working', 'building', 'questions', 'route', 'cities'].includes(state.pane)) {
        cancelRun();
        return;
      }
      closeAiPlanner();
    },
  });
  state = { root, focus, pane: 'setup', run: null, draft: null, warnings: [], window: null, saving: false, failedModel: '', models: [], shortOverride: null, testAbort: null, slow: new Set() };
  // Provider calls that failed or needed a second attempt are kept for the "Technical details" (not the connection test).
  setDiagnosticsSink((d) => {
    if (d.stage !== 'connection test') state?.run?.diag.push(d);
  });
  refreshModelPlan();

  root.addEventListener('click', (e) => {
    if (e.target === root && state && (state.pane === 'setup' || state.pane === 'error')) closeAiPlanner();
  });
  document.getElementById('ai-setup-form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    void generate();
  });
  document.getElementById('ai-cancel')!.addEventListener('click', closeAiPlanner);
  document.getElementById('ai-stop')!.addEventListener('click', cancelRun);
  document.getElementById('ai-build-cancel')!.addEventListener('click', cancelRun);
  document.getElementById('ai-working-skip')!.addEventListener('click', () => state?.run?.skipQuestions?.abort());
  document.getElementById('ai-express')!.addEventListener('click', () => void generate({ express: true }));
  document.getElementById('ai-q-skip')!.addEventListener('click', () => {
    const run = state?.run;
    if (!run?.carousel) return;
    run.carousel.skip();
    renderCurrentQuestion(run);
  });
  document.getElementById('ai-q-back')!.addEventListener('click', () => {
    const run = state?.run;
    if (!run?.carousel) return;
    readCurrentQuestion(run);
    if (run.carousel.back()) renderCurrentQuestion(run);
  });
  document.getElementById('ai-q-skip-all')!.addEventListener('click', () => {
    const run = state?.run;
    if (!run?.carousel) return;
    readCurrentQuestion(run);
    finishQuestions(run);
  });
  document.getElementById('ai-questions-form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const run = state?.run;
    if (!run?.carousel) return;
    readCurrentQuestion(run);
    run.carousel.next();
    renderCurrentQuestion(run);
  });
  document.getElementById('ai-cities-form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state?.run) submitCity(state.run);
  });
  document.getElementById('ai-cities-skip')!.addEventListener('click', () => {
    const run = state?.run;
    const step = run?.plan?.step;
    if (!run?.plan || !step) return;
    run.hotelAbort?.abort();
    if (step.kind === 'tastes') run.plan.answerTastes(null);
    else run.plan.answerHotel(null);
    refreshAfterCity(run);
  });
  document.getElementById('ai-cities-skip-all')!.addEventListener('click', () => {
    const run = state?.run;
    if (!run?.plan) return;
    run.plan.skipAll();
    afterCities(run);
  });
  document.getElementById('ai-cities-cancel')!.addEventListener('click', cancelRun);
  document.getElementById('ai-route-back')!.addEventListener('click', cancelRun);
  document.getElementById('ai-route-adjust')!.addEventListener('click', () => void adjustRoute());
  document.getElementById('ai-route-go')!.addEventListener('click', draftDetails);
  document.getElementById('ai-route-note')!.addEventListener('input', () => {
    if (state?.run) refreshRouteControls(state.run);
  });
  document.getElementById('ai-build-use')!.addEventListener('click', () => {
    const run = state?.run;
    if (run?.session?.useWhatIHave()) finalize(run);
  });
  document.getElementById('ai-back')!.addEventListener('click', () => show('setup'));
  document.getElementById('ai-error-load')!.addEventListener('click', () => {
    show('setup');
    void loadModels();
  });
  document.getElementById('ai-error-alt')!.addEventListener('click', () => void tryAnotherModel());
  document.getElementById('ai-retry')!.addEventListener('click', () => void generate({ reuseQuestions: true }));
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
