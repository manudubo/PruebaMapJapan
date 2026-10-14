/**
 * Entry point of the operator mail test, bundled to dist/mail-test.mjs next to
 * server.mjs (npm run build:node). See node/mail-test.ts.
 */
import { runMailTest } from './node/mail-test';

runMailTest(process.argv.slice(2), process.env, {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
}).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`mail test crashed: ${err instanceof Error ? err.message : 'unknown error'}`);
    process.exit(1);
  },
);
