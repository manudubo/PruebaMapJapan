import { defineConfig } from 'vitest/config';
import { testWorkerCount } from './src/test-utils/global-setup';

export default defineConfig({
  test: {
    // ARCH-06: creates an ephemeral, migrated Postgres database per run
    // (TEST_DATABASE_URL, default postgresql://postgres:postgres@localhost:5432/postgres).
    globalSetup: ['./src/test-utils/global-setup.ts'],
    setupFiles: ['./src/test-utils/setup.ts'],
    // DB-backed test files TRUNCATE their database between tests, so two files must never share one:
    // each worker gets its own clone of the migrated template (global-setup.ts) and runs its files in turn.
    poolOptions: { forks: { maxForks: testWorkerCount(), minForks: 1 } },
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
