/**
 * Cross-tab auth signals.
 *
 * Tokens live in each tab's memory, but the Keycloak SSO session is shared by every tab of the
 * browser. When one tab signs in or out the others learn about it through a tiny signal:
 * BroadcastChannel where it exists, a localStorage `storage` event otherwise (older Safari).
 * The payload is only the word 'login' or 'logout' (+ a nonce so storage events always fire):
 * never a token, an address or an id. A signal is a hint to re-check the session with Keycloak,
 * not proof, so a forged or stale signal can at worst cause one extra check.
 */

export type AuthSignal = 'login' | 'logout';

export const AUTH_CHANNEL = 'travelmap-auth';
export const AUTH_SIGNAL_STORAGE_KEY = 'travelmap.auth.signal';

type Listener = (signal: AuthSignal) => void;

export interface AuthSignals {
  post(signal: AuthSignal): void;
  /** Subscribe to signals from OTHER tabs (never your own). Returns an unsubscribe. */
  subscribe(listener: Listener): () => void;
}

function isSignal(value: unknown): value is AuthSignal {
  return value === 'login' || value === 'logout';
}

function broadcastChannelSignals(): AuthSignals | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(AUTH_CHANNEL);
  } catch {
    return null;
  }
  return {
    post: (signal) => {
      try {
        channel.postMessage({ signal });
      } catch {
        // Channel closed: nothing to tell the other tabs with.
      }
    },
    subscribe: (listener) => {
      const onMessage = (e: MessageEvent): void => {
        const signal = (e.data as { signal?: unknown } | null)?.signal;
        if (isSignal(signal)) listener(signal);
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
  };
}

function storageSignals(): AuthSignals {
  return {
    post: (signal) => {
      try {
        window.localStorage.setItem(AUTH_SIGNAL_STORAGE_KEY, `${signal}:${Date.now()}:${Math.random().toString(36).slice(2)}`);
      } catch {
        // Storage blocked: other tabs find out on their next token refresh instead.
      }
    },
    subscribe: (listener) => {
      const onStorage = (e: StorageEvent): void => {
        if (e.key !== AUTH_SIGNAL_STORAGE_KEY || !e.newValue) return;
        const signal = e.newValue.split(':')[0];
        if (isSignal(signal)) listener(signal);
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}

/** The best transport this browser has. */
export function createAuthSignals(): AuthSignals {
  return broadcastChannelSignals() ?? storageSignals();
}

/** Test-only: force the localStorage transport. */
export function __createStorageSignalsForTests(): AuthSignals {
  return storageSignals();
}
