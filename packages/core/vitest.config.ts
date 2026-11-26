import { defineConfig } from 'vitest/config';

// Pure domain tests sit next to the code (src/**/*.test.ts). Tests of commands
// and of the kernel run against one real Postgres (test/global-setup.ts).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
