import { defineConfig } from 'vitest/config';

// Everything here runs against the stand-in model: no test calls a paid API.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
