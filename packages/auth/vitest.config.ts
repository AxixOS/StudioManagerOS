import { defineConfig } from 'vitest/config';

// Signing in is tested against one real Postgres (test/global-setup.ts) and the
// real auth library, with no browser and no network.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
