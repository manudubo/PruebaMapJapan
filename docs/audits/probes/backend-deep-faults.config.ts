import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Opt-in historical diagnostics: assertions intentionally describe observed defects. */
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  test: {
    include: ['docs/audits/probes/backend-deep-faults.probe.ts'],
    globalSetup: ['backend/src/test-utils/global-setup.ts'],
    setupFiles: ['backend/src/test-utils/setup.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
