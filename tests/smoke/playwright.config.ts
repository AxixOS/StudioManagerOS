import { defineConfig } from '@playwright/test';
import { SMOKE_BASE_URL } from './support/ports.ts';
import { reportDir } from './support/screens.ts';

/** The Lighthouse runs. They get a project of their own, which goes last. */
const VITALS = 'site-vitals.spec.ts';

/**
 * The smoke suite: one spec per feature, main path only (CLAUDE.md, "Smoke-test protocol").
 * It runs the production build against the whole local stack (support/stack.ts),
 * in the installed Chrome.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: 'test-results/artifacts',
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  // A test here is a whole journey with real emails, so it gets a minute.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: reportDir }],
    ['./support/gallery-reporter.ts'],
  ],
  use: {
    baseURL: SMOKE_BASE_URL,
    channel: 'chrome',
    // Fixed, so a run reads the same on any machine: English interface, Vienna time.
    locale: 'en-GB',
    timezoneId: 'Europe/Vienna',
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: VITALS,
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      // Public pages are also captured at phone size. Tag those tests with @public.
      name: 'phone',
      testIgnore: VITALS,
      grep: /@public/,
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // The speed budget. It starts only when the two projects above have finished,
      // so no other browser is busy on this machine while a page is being timed.
      name: 'vitals',
      testMatch: VITALS,
      dependencies: ['desktop', 'phone'],
      use: { viewport: { width: 1440, height: 1200 } },
    },
  ],
  webServer: {
    command: 'node support/stack.ts',
    url: `${SMOKE_BASE_URL}/healthz`,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: 'pipe',
    stderr: 'pipe',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
