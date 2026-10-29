import { beforeEach } from 'vitest';
import { registerCatalog } from '@/i18n';
import { es } from '@/i18n/catalog/es';
import { __resetLocaleForTests } from '@/i18n/locale';

// Production fetches the Spanish chunk only for a Spanish page; tests switch language at will, so it is always there.
registerCatalog('es', es);

// The language is deterministic in tests: English (jsdom's navigator is en-US) unless a test sets another.
beforeEach(() => {
  __resetLocaleForTests();
});

if (typeof PromiseRejectionEvent === 'undefined') {
  (globalThis as Record<string, unknown>).PromiseRejectionEvent = class PromiseRejectionEvent extends Event {
    readonly promise: Promise<unknown>;
    readonly reason: unknown;
    constructor(type: string, init: { promise: Promise<unknown>; reason: unknown; cancelable?: boolean }) {
      super(type, { cancelable: init.cancelable ?? false });
      this.promise = init.promise;
      this.reason = init.reason;
    }
  };
}

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});
