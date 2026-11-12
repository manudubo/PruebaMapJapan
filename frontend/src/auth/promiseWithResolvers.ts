/**
 * Promise.withResolvers polyfill. keycloak-js 26 calls it, and it only exists from Safari 17.4,
 * Chrome 119 and Firefox 121, above the supported floor (iOS 16, Chrome 100, Firefox 115). Without
 * it the login breaks with "Promise.withResolvers is not a function" on those browsers.
 *
 * Imported for its side effect BEFORE keycloak-js is loaded (see keycloak.ts). Does nothing when
 * the browser already has the method.
 */

export interface PromiseWithResolvers<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

export function withResolvers<T>(): PromiseWithResolvers<T> {
  let resolve!: PromiseWithResolvers<T>['resolve'];
  let reject!: PromiseWithResolvers<T>['reject'];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Install the method when missing; returns true when it had to. */
export function installPromiseWithResolvers(target: PromiseConstructor = Promise): boolean {
  const p = target as unknown as { withResolvers?: unknown };
  if (typeof p.withResolvers === 'function') return false;
  Object.defineProperty(target, 'withResolvers', {
    value: withResolvers,
    writable: true,
    configurable: true,
  });
  return true;
}

installPromiseWithResolvers();
