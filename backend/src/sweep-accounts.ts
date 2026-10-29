/**
 * Entry point of the operator account sweep, bundled to dist/sweep-accounts.mjs next to server.mjs
 * (npm run build:node). See node/account-sweep.ts and deploy/selfhost/scripts/sweep-accounts.sh.
 */
import { closeDbPools } from './db';
import { runSweepAccounts } from './node/account-sweep';

runSweepAccounts(process.argv.slice(2), process.env, {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
}).then(
  async (code) => {
    await closeDbPools();
    process.exit(code);
  },
  (err: unknown) => {
    console.error(`account sweep crashed: ${err instanceof Error ? err.name : 'unknown error'}`);
    process.exit(1);
  },
);
