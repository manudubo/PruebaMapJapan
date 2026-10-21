import { expect } from '@playwright/test';
import type { Route } from '@playwright/test';

/**
 * Shared answer of the fake backends (mockApi, mockTripStore, mockAuthFlows) for a request they do not model.
 *
 * Why: a fake that answers 200 `{success:true, data:[]}` to everything it does not know turns a typo in an
 * endpoint or a verb (POST /trips/1/publish-typo, DELETE /users/me) into a green test whenever the spec only
 * looks at the screen (docs/audits/2026-10-15-test-assurance.md, TA-01). The real backend answers such a
 * request with a 404 or 405 of its own; the fake must not invent either, so it says so loudly instead:
 *
 *   - status 599 with `{ success: false, error: 'mock_unmodelled', code: 'mock_unmodelled' }`, which no real
 *     backend sends, so the app shows its failure state and a human reading the trace sees why;
 *   - the request is recorded in `violations` (returned by the fake next to `calls`);
 *   - unless the spec opted in with `allowUnmodelled`, a soft assertion fails the running test at once, so a
 *     spec cannot stay green while its app talks to a route the fake does not model.
 *
 * A spec that probes unmodelled requests on purpose passes `allowUnmodelled: true` and asserts on `violations`.
 * To make a route known, MODEL it in the fake (verb, status, envelope from contracts/api-fidelity.json); do not
 * add a catch-all.
 */
export const UNMODELLED_STATUS = 599;

export interface Violation {
  method: string;
  /** Path below `/api`, without query string. */
  path: string;
  reason: string;
}

/** Shared by the fakes: recorded violations, readable by specs (`calls.violations`). */
export type WithViolations<T> = T & { violations: Violation[] };

export async function rejectUnmodelled(
  route: Route,
  violations: Violation[],
  v: Violation,
  allow = false,
): Promise<void> {
  violations.push(v);
  if (!allow) {
    try {
      expect.soft(false, `the fake API does not model ${v.method} ${v.path} (${v.reason}): model the route in tests/e2e/fixtures instead of answering 200`).toBe(true);
    } catch {
      // Outside a running test (a late request after teardown): the 599 below is still the answer.
    }
  }
  await route.fulfill({
    status: UNMODELLED_STATUS,
    contentType: 'application/json',
    body: JSON.stringify({ success: false, error: 'mock_unmodelled', code: 'mock_unmodelled', message: `${v.method} ${v.path}: ${v.reason}` }),
  });
}

/** Attach `violations` to a calls array without making it an enumerable member (specs compare the calls with toEqual). */
export function withViolations<T extends unknown[]>(calls: T, violations: Violation[]): WithViolations<T> {
  Object.defineProperty(calls, 'violations', { value: violations, enumerable: false });
  return calls as WithViolations<T>;
}
