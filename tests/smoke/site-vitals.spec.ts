/**
 * The Core Web Vitals budget of the public site (non-negotiable 12).
 *
 * Lighthouse loads pages of the two demo studios on a simulated mid-range
 * phone with a slow connection and on a desktop, and this holds the results to
 * a budget. The two demo sites cover both layouts.
 *
 * This file runs in its own project, after every other test has finished (see
 * playwright.config.ts): a speed measurement taken while other browsers are
 * busy on the same machine would measure them, not the page.
 */
import { pathToFileURL } from 'node:url';
import { demoStudios } from '@studio/db/local';
import { expect, test } from '@playwright/test';
import type { LaunchedChrome } from 'chrome-launcher';
import {
  launchChrome,
  measureSeveral,
  PHONE_TOLERANCE,
  phoneSpeed,
  type FormFactor,
} from './support/lighthouse.ts';
import { shot } from './support/screens.ts';
import { siteUrl } from './support/site.ts';

/** Google's own thresholds for "good", measured in the lab. */
const BUDGET = {
  lcpMs: 2500,
  cls: 0.1,
  tbtMs: 200,
  performance: 0.9,
  accessibility: 1,
  bestPractices: 0.95,
};

const PAGES = [
  { name: 'classic-home', url: siteUrl(demoStudios.a.host), step: 'site-vitals-01-classic-home' },
  {
    name: 'editorial-home',
    url: siteUrl(demoStudios.b.host),
    step: 'site-vitals-02-editorial-home',
  },
  {
    // The heaviest demo page: twelve photographs and a video block.
    name: 'classic-portfolio',
    url: siteUrl(demoStudios.a.host, '/portfolio'),
    step: 'site-vitals-03-classic-portfolio',
  },
] as const;

const FORM_FACTORS: readonly FormFactor[] = ['phone', 'desktop'];

/**
 * How often each page is measured. The phone's numbers are close to the budget
 * and move from run to run (one page gave 146, 178 and 201 ms of blocking in
 * three runs in a row), so it gets five: the speed is their median, and a
 * layout shift in any of them counts. Five is Lighthouse's own advice: "the
 * median of 5 runs is twice as stable as 1 run". The desktop is far from its
 * limits and gets one.
 */
const RUNS: Record<FormFactor, number> = { phone: 5, desktop: 1 };

test.describe.configure({ mode: 'serial' });

let chrome: LaunchedChrome;

test.beforeAll(async () => {
  chrome = await launchChrome();
});

test.afterAll(() => {
  chrome.kill();
});

for (const target of PAGES) {
  for (const formFactor of FORM_FACTORS) {
    test(`${target.name} stays within the budget on a ${formFactor}`, async ({
      page,
    }, testInfo) => {
      // Room for five runs, and for runs that are taken again because the machine's speed had changed.
      test.setTimeout(360_000);
      // Asked for once first, so what is measured is the page and not a server
      // process answering its very first request.
      await page.goto(target.url);
      const measured = await measureSeveral(
        chrome,
        target.url,
        formFactor,
        target.name,
        RUNS[formFactor],
      );
      const { failing, reportFile, ...numbers } = measured;
      testInfo.annotations.push({ type: 'lighthouse', description: JSON.stringify(numbers) });
      console.log(`  ${target.name} on a ${formFactor}: ${JSON.stringify(numbers)}`);

      if (formFactor === 'phone') {
        // Measured on the phone the budget is about, whatever machine this is (ADR 0040).
        const phone = phoneSpeed(measured.machineSpeed, measured.slowdown);
        expect.soft(phone, 'the simulated phone').toBeGreaterThan(1 - PHONE_TOLERANCE);
        expect.soft(phone, 'the simulated phone').toBeLessThan(1 + PHONE_TOLERANCE);
      }
      expect.soft(measured.lcpMs, 'Largest Contentful Paint').toBeLessThanOrEqual(BUDGET.lcpMs);
      expect.soft(measured.cls, 'Cumulative Layout Shift').toBeLessThanOrEqual(BUDGET.cls);
      expect.soft(measured.tbtMs, 'Total Blocking Time').toBeLessThanOrEqual(BUDGET.tbtMs);
      expect.soft(measured.performance, 'performance').toBeGreaterThanOrEqual(BUDGET.performance);
      expect
        .soft(measured.accessibility, `accessibility: ${failing.accessibility.join(', ')}`)
        .toBeGreaterThanOrEqual(BUDGET.accessibility);
      expect
        .soft(measured.bestPractices, `best practices: ${failing['best-practices'].join(', ')}`)
        .toBeGreaterThanOrEqual(BUDGET.bestPractices);
      // Everything search engines ask of a page, except being open to them: this is the
      // test environment, which tells crawlers to stay out on purpose (site-seo.spec.ts).
      expect
        .soft(
          failing.seo.filter((audit) => audit !== 'is-crawlable'),
          'seo',
        )
        .toEqual([]);

      if (formFactor === 'phone') {
        // The report itself, as a picture for the gallery.
        await page.goto(pathToFileURL(reportFile).href);
        await expect(page.locator('.lh-scores-header')).toBeVisible();
        await shot(page, testInfo, target.step);
      }
    });
  }
}
