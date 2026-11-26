import { defineConfig } from 'vitest/config';

// The image job is tested against a real Postgres (test/global-setup.ts) and a
// local object store, because its promises are about rows and files.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 60_000,
  },
});
