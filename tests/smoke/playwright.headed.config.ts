import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';

/**
 * The run that closes each phase on camera: a visible browser, slowed down
 * enough to follow, with a full trace of every test.
 */
export default defineConfig({
  ...base,
  workers: 1,
  use: {
    ...base.use,
    headless: false,
    trace: 'on',
    launchOptions: { slowMo: 300 },
  },
});
