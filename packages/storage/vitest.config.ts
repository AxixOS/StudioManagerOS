import { defineConfig } from 'vitest/config';

// The adapter is tested against the local store over HTTP: the same library
// and the same requests the application sends to the hosted one.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
