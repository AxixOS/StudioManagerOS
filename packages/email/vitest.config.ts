import { defineConfig } from 'vitest/config';

// Rendering and transport choice are pure. The sandbox transport is tested
// against a real Postgres (test/global-setup.ts), because its promise is about rows.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
