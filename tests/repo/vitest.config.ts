import { defineConfig } from 'vitest/config';

// These checks read the repository from the disk, so how long one takes is the
// machine's doing, not the code's. The check that opens every file of the code
// needs a tenth of a second by itself, and once needed 5.8 seconds: the dev
// stack and the screen recorder were running and little memory was left. The
// test library's own limit of five seconds is meant for tests that compute.
// Every other package that touches the disk has a limit of its own for the
// same reason.
export default defineConfig({
  test: {
    testTimeout: 30_000,
  },
});
