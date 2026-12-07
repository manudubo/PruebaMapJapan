/**
 * Words for the header's save indicator and the recovery banners.
 * Pure: the DOM side only renders what these return.
 */

import { t } from '@/i18n';
import type { QueueSnapshot } from './saveQueue';

export type StatusState = 'idle' | 'saved' | 'saving' | 'error' | 'offline';

export interface StatusView {
  state: StatusState;
  text: string;
  /** When the last save landed ("Last saved at 14:05"), for the tooltip and the screen-reader description; '' before any save. */
  when: string;
}

function whenText(at: number | null): string {
  if (at === null) return t('editor.status.neverSaved');
  const time = new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return t('editor.status.lastSaved', { time });
}

export function describeStatus(s: QueueSnapshot, dirty = false): StatusView {
  const when = whenText(s.lastSavedAt);
  if (s.status === 'error') return { state: 'error', text: t('editor.status.error'), when };
  if (s.status === 'offline') return { state: 'offline', text: t('editor.status.offline'), when };
  if (s.status === 'saving' || dirty) return { state: 'saving', text: t('editor.status.saving'), when };
  if (s.lastSavedAt !== null) return { state: 'saved', text: t('editor.status.saved'), when };
  return { state: 'idle', text: t('editor.status.idle'), when };
}

export interface BannerView {
  kind: 'error' | 'offline' | 'issues';
  title: string;
  detail: string;
  /** Show a Retry button. */
  retry: boolean;
  /** Show Reload-from-server. */
  reload: boolean;
  /**
   * The save failed because the session ended. The page already has the one session notice, with Sign in inside
   * (auth/authStatusUI.ts, hosted next to the banners), so no banner of its own says it a second time (WP-03, D-06).
   */
  session: boolean;
}

/** The persistent banner for the current snapshot, or null when there is nothing to say. */
export function describeBanner(s: QueueSnapshot): BannerView | null {
  if (s.error) {
    const auth = s.error.kind === 'auth';
    const verify = s.error.kind === 'verify';
    return {
      kind: 'error',
      title: verify ? t('editor.banner.verify') : t('editor.banner.notSaved'),
      detail: s.error.willRetry ? t('editor.banner.retrying', { message: s.error.message }) : s.error.message,
      retry: !auth,
      reload: false,
      session: auth,
    };
  }
  if (s.status === 'offline') {
    return {
      kind: 'offline',
      title: t('editor.banner.offlineTitle'),
      detail: t('editor.banner.offlineDetail'),
      retry: false,
      reload: false,
      session: false,
    };
  }
  if (s.issues.length > 0) {
    const first = s.issues[0]!;
    return {
      kind: 'issues',
      title: t('editor.banner.issuesTitle'),
      detail: s.issues.length > 1 ? t('editor.banner.issueMore', { first: `${first.label}: ${first.message}`, n: s.issues.length - 1 }) : `${first.label}: ${first.message}`,
      retry: false,
      reload: true,
      session: false,
    };
  }
  return null;
}
