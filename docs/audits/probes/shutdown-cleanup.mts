// Diagnostic only. No sockets, DB or production state are used.
// Run from the repo root: ./node_modules/.bin/tsx docs/audits/probes/shutdown-cleanup.mts
import { gracefulShutdown } from '../../../backend/src/node/runtime.ts';

const server = {
  close(done: () => void) { done(); },
  closeIdleConnections() {},
  closeAllConnections() {},
};
const started = performance.now();
const outcome = await Promise.race([
  gracefulShutdown(server as never, 25, () => new Promise<void>(() => {}))
    .then(() => 'finished'),
  new Promise<string>((resolve) => setTimeout(() => resolve('cleanup_still_pending'), 100)),
]);
console.log(JSON.stringify({ outcome, configuredDrainTimeoutMs: 25,
  observedAfterMs: Math.round(performance.now() - started),
  scope: 'simulated cleanup that never settles; no actual database shutdown' }));
