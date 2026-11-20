/**
 * The AI provider key the person asked this device to remember (WP-17, docs/design/mobile-ux-v2/WP-17-ai-planner-mobile.md).
 *
 * Opt-in only: nothing here runs unless the person ticked "Remember my key on this device". Where it lives: this
 * browser's localStorage, one entry per account (`travelmap.aiKey.<sub>`), as plain JSON `{ v, provider, key }`. Not on
 * our server, not in a cookie, not in the URL, not in the service-worker cache, not in the saved trip (WP-10) or in the change
 * queue (WP-11), and never sent anywhere but the provider the person chose (modules/ai/providers.ts sets it as a request
 * header, never in a URL).
 *
 * The trade-off, stated plainly: any script that runs on this origin can read it, and so can anyone who can open this
 * browser profile. IndexedDB would not change that (same origin, same readers), and encrypting it with a key kept in the
 * same browser would only hide it from a casual look at the disk, so it is kept plain and the weight is on the mitigations:
 * the page's CSP has no `unsafe-inline` for scripts, `connect-src` lists the exact origins the page may call, and the entry
 * is removed at sign-out and account deletion (auth/clientState.ts lists the prefix). The person can also remove it at any
 * time with "Forget key".
 *
 * Pure apart from localStorage; storage can be missing or blocked, so every call is guarded and answers "nothing saved".
 */

import { AI_KEY_STORAGE_PREFIX } from '@/auth/clientState';
import { providerById, type AiProviderId } from '@/data/aiProviders';

export interface RememberedKey {
  provider: AiProviderId;
  key: string;
}

const VERSION = 1;
/** Longest key accepted: real keys are well under 300 characters. */
const MAX_KEY_CHARS = 512;

const storageKey = (sub: string): string => `${AI_KEY_STORAGE_PREFIX}${sub}`;

/** The remembered key of this account, or null (none, unreadable, a provider this build does not know). */
export function loadRememberedKey(sub: string): RememberedKey | null {
  if (!sub) return null;
  try {
    const raw = window.localStorage.getItem(storageKey(sub));
    if (raw === null) return null;
    const found = parse(raw);
    if (found) return found;
    // A shape this build does not understand is not kept: it would never be used and would only sit there.
    window.localStorage.removeItem(storageKey(sub));
  } catch {
    // Blocked or unreadable storage: nothing remembered.
  }
  return null;
}

function parse(raw: string): RememberedKey | null {
  let o: { v?: unknown; provider?: unknown; key?: unknown } | null;
  try {
    o = JSON.parse(raw) as typeof o;
  } catch {
    return null;
  }
  if (o && o.v === VERSION && typeof o.provider === 'string' && providerById(o.provider) && typeof o.key === 'string' && o.key.trim() !== '' && o.key.length <= MAX_KEY_CHARS) {
    return { provider: o.provider as AiProviderId, key: o.key };
  }
  return null;
}

/** Save the key for this account. False when the browser refused (blocked storage, quota): the key is then not kept. */
export function rememberKey(sub: string, provider: AiProviderId, key: string): boolean {
  const k = key.trim();
  if (!sub || k === '' || k.length > MAX_KEY_CHARS || !providerById(provider)) return false;
  try {
    window.localStorage.setItem(storageKey(sub), JSON.stringify({ v: VERSION, provider, key: k }));
    return true;
  } catch {
    return false;
  }
}

/** Delete this account's remembered key. */
export function forgetRememberedKey(sub: string): void {
  if (!sub) return;
  try {
    window.localStorage.removeItem(storageKey(sub));
  } catch {
    // Nothing was written, nothing to delete.
  }
}

/** The key as shown on screen: never the whole of it. Only a long key shows its last four characters. */
export function maskKey(key: string): string {
  const k = key.trim();
  return k.length >= 16 ? `••••${k.slice(-4)}` : '••••';
}

/**
 * Which provider a pasted key looks like, from its public prefix (Google "AIza", OpenRouter "sk-or-", OpenAI "sk-"), or
 * null when it matches none. Only a hint to pick the provider; nothing is sent.
 */
export function detectProvider(key: string): AiProviderId | null {
  const k = key.trim();
  if (k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-or-')) return 'openrouter';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}
