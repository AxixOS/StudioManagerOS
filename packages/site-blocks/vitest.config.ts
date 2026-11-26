import { defineConfig } from 'vitest/config';

// Rendering a block is pure: content in, markup out. No database, no browser.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
