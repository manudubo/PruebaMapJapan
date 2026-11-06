/**
 * DOM pieces for the diagnostics of the "Plan with AI" dialog: the collapsed "Technical details" with a
 * "Copy details" button (error pane and drafting pane), and the connection test result.
 *
 * All text reaches the page through textContent. The details are plain text with no key and no request
 * text (modules/ai/diagnostics.ts); they are selectable and copyable so the person can send them on.
 */

import { t } from '@/i18n';
import type { ConnectionTestResult, ProbeResult } from '@/modules/ai/connectionTest';
import { el } from './aiPlannerView';

/** `<details>` with the text, a Copy button and a polite status line. Hidden until it has text. */
export function buildTech(prefix: string): HTMLElement {
  const copy = el('button', { type: 'button', class: 'btn btn-secondary', id: `${prefix}-copy` }, t('ai.tech.copy'));
  copy.addEventListener('click', () => void copyDetails(prefix));
  return el(
    'details',
    { class: 'ai-tech', id: `${prefix}-tech`, hidden: true },
    el('summary', {}, t('ai.tech.summary')),
    el('p', { class: 'ai-hint', id: `${prefix}-tech-hint` }, t('ai.tech.hint')),
    el('pre', { class: 'ai-tech-text', id: `${prefix}-tech-text`, tabindex: '0', 'aria-label': t('ai.tech.textLabel'), 'aria-describedby': `${prefix}-tech-hint` }),
    el('div', { class: 'form-actions' }, copy),
    el('p', { class: 'ai-hint', id: `${prefix}-copy-status`, role: 'status', 'aria-live': 'polite' }),
  );
}

/** Show `text` in the details of `prefix`, or hide the block when there is none. */
export function setTech(prefix: string, text: string): void {
  const box = document.getElementById(`${prefix}-tech`);
  const pre = document.getElementById(`${prefix}-tech-text`);
  if (!box || !pre) return;
  pre.textContent = text;
  box.toggleAttribute('hidden', text === '');
  const status = document.getElementById(`${prefix}-copy-status`);
  if (status) status.textContent = '';
}

async function copyDetails(prefix: string): Promise<void> {
  const pre = document.getElementById(`${prefix}-tech-text`);
  const status = document.getElementById(`${prefix}-copy-status`);
  if (!pre || !status) return;
  const text = pre.textContent ?? '';
  try {
    if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    status.textContent = t('ai.tech.copied');
  } catch {
    // Select the text so Ctrl+C works, and say so.
    const range = document.createRange();
    range.selectNodeContents(pre);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    pre.focus();
    status.textContent = t('ai.tech.copyFailed');
  }
}

const secs = (n: number | null): string => (n === null ? t('ai.tech.never') : t('ai.tech.seconds', { n }));

function probeLine(label: string, p: ProbeResult): string {
  const firstByte = t('ai.tech.firstByte', { t: secs(p.firstByteS) });
  const timing = t('ai.tech.timing', { headers: secs(p.headersS), total: secs(p.totalS) });
  if (p.ok) return t('ai.tech.works', { label, firstByte, timing });
  const why = p.errorMessage ?? p.errorKind ?? t('ai.tech.noAnswer');
  return t('ai.tech.failed', { label, why, firstByte, timing, http: p.status !== null ? t('ai.tech.http', { status: p.status }) : '' });
}

/** The connection test result as a short list inside `box` (a polite live region). */
export function renderTestResult(box: HTMLElement, r: ConnectionTestResult): void {
  box.replaceChildren(
    el('p', {}, t('ai.test.tested', { model: r.model })),
    el('ul', { class: 'ai-warnings' }, el('li', {}, probeLine(t('ai.test.streamingLabel'), r.stream)), el('li', {}, probeLine(t('ai.test.plainLabel'), r.plain))),
    el('p', { class: 'ai-test-verdict' }, t('ai.test.result', { verdict: r.verdict })),
  );
}
