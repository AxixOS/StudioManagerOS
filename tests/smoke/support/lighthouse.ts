/**
 * Runs Lighthouse against a page of the smoke stack, in a Chrome of its own.
 *
 * Lighthouse is used as a library here, not through the Lighthouse CI wrapper:
 * the pages it measures are served by the stack the smoke suite has already
 * started, so there is one stack and one command, and no report is uploaded
 * anywhere.
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, type LaunchedChrome } from 'chrome-launcher';
import lighthouse, { desktopConfig, type Result } from 'lighthouse';
import { lighthouseDir } from './screens.ts';

export type FormFactor = 'phone' | 'desktop';

/** A headless Chrome for Lighthouse to drive. One is enough for a whole file of runs. */
export function launchChrome(): Promise<LaunchedChrome> {
  return launch({
    chromeFlags: [
      '--headless=new',
      '--disable-gpu',
      // CI runners do not allow Chrome's own sandbox; the runner itself is the sandbox there.
      ...(process.env.CI === undefined ? [] : ['--no-sandbox']),
    ],
  });
}

/**
 * The phone every machine simulates (ADR 0040).
 *
 * Lighthouse makes a phone out of the machine it runs on by slowing that
 * machine's processor by a factor, four by default. So the phone is as fast as
 * the machine is at that moment: the same page measured 30 ms of blocking on
 * one of the pipeline's machines and 277 ms on a desk where another program
 * was busy. Lighthouse also measures how fast the machine is, and says what to
 * do with that number: choose the factor by it.
 *
 * Here the phone is fixed instead: it is what the factor four makes of a
 * machine of speed 1750, the middle of what Lighthouse calls a high-end desktop
 * and the kind of machine its default is meant for. A faster machine is slowed
 * more, a slower or a busy one less.
 */
export const PHONE = { machineSpeed: 1750, slowdown: 4 } as const;

/** How far the simulated phone may be from the one above for a measurement to count. */
// 15 percent was too narrow: on a busy afternoon this machine's speed moved by a fifth from one
// run to the next, and the measurement gave up although the page was far within its budget.
export const PHONE_TOLERANCE = 0.2;

/** The factor that makes the phone above out of a machine of this speed. */
export const slowdownFor = (machineSpeed: number | undefined): number =>
  machineSpeed === undefined
    ? PHONE.slowdown
    : Math.min(20, Math.max(1, (PHONE.slowdown * machineSpeed) / PHONE.machineSpeed));

/**
 * How fast the simulated phone of a measurement was, against the one above:
 * 1 is the same phone, 1.5 a phone half as fast again.
 */
export const phoneSpeed = (machineSpeed: number, slowdown: number): number =>
  machineSpeed / slowdown / (PHONE.machineSpeed / PHONE.slowdown);

/** How fast this machine was in the last measurement. It is the best guess for the next. */
let lastMachineSpeed: number | undefined;

export interface Measured {
  /**
   * The factor the machine's processor was slowed by to make the phone. `1` on
   * a desktop, which is measured as the machine it runs on.
   */
  slowdown: number;
  /** How many runs were thrown away and taken again, because the machine's speed had changed. */
  retaken: number;
  /** Largest Contentful Paint, in milliseconds: the main content is on screen. */
  lcpMs: number;
  /** Cumulative Layout Shift: how much the page jumps while it loads. */
  cls: number;
  /** Total Blocking Time, in milliseconds: the lab's stand-in for responsiveness. */
  tbtMs: number;
  performance: number;
  accessibility: number;
  bestPractices: number;
  /**
   * How fast the machine that ran the test is, by Lighthouse's own benchmark.
   * A slow machine makes every simulated number worse; this says how slow.
   */
  machineSpeed: number;
  /** Audits that did not pass, by category. */
  failing: Record<'accessibility' | 'best-practices' | 'seo', string[]>;
  /** Where the full report was saved. */
  reportFile: string;
}

const failing = (report: Result, category: string): string[] =>
  (report.categories[category]?.auditRefs ?? []).flatMap((reference) => {
    const audit = report.audits[reference.id];
    return audit !== undefined && audit.score !== null && audit.score < 1 ? [audit.id] : [];
  });

const middle = (values: number[]): number =>
  [...values].sort((first, second) => first - second)[Math.floor(values.length / 2)] ?? Number.NaN;

/**
 * Measures one page several times.
 *
 * The timings of a simulated phone move with whatever else the machine is doing
 * for a moment: one run can be off by a third. So speed is the median of the
 * runs, which is what Lighthouse itself recommends and what keeps a budget from
 * failing by chance.
 *
 * A layout shift is not noise, though: if the page jumped in any run, it can
 * jump for a visitor. So the shift reported is the worst of the runs, and so
 * are the scores that do not depend on timing.
 *
 * On a phone, a run counts only if it simulated the phone the budget is about.
 * The machine is slowed by what its speed in the run before suggests, and the
 * run itself says how fast the machine then really was. If the two are too far
 * apart, the run is thrown away and taken again. A machine whose speed keeps
 * changing gives no measurement, which is better than a wrong one.
 */
export async function measureSeveral(
  chrome: LaunchedChrome,
  url: string,
  formFactor: FormFactor,
  name: string,
  runs: number,
): Promise<Measured> {
  const results: Measured[] = [];
  const thrownAway: string[] = [];
  for (let run = 1; results.length < runs; run++) {
    if (thrownAway.length > 2 * runs) {
      throw new Error(
        `The speed of this machine kept changing while ${name} was measured, so too few runs simulated the phone the budget is about (${thrownAway.join('; ')}). Measure again when the machine is quieter.`,
      );
    }
    const slowdown = formFactor === 'phone' ? slowdownFor(lastMachineSpeed) : undefined;
    const result = await measure(chrome, url, formFactor, `${name}.run-${run}`, slowdown);
    if (formFactor === 'phone') {
      lastMachineSpeed = result.machineSpeed;
      // Judged by the factor the report says was used, not by the one asked for.
      const speed = phoneSpeed(result.machineSpeed, result.slowdown);
      if (Math.abs(speed - 1) > PHONE_TOLERANCE) {
        const why = `machine speed ${result.machineSpeed} slowed ${result.slowdown} times is a phone ${speed.toFixed(2)} times as fast`;
        thrownAway.push(why);
        // Said at once, so a run that takes longer shows why.
        console.log(`  ${name} on a phone, run ${run} is taken again: ${why}`);
        rmSync(result.reportFile, { force: true });
        continue;
      }
      console.log(
        `  ${name} on a phone, run ${run} counts: machine speed ${result.machineSpeed}, slowed ${result.slowdown} times, ${result.tbtMs} ms blocking`,
      );
    }
    results.push(result);
  }
  const of = (pick: (result: Measured) => number): number[] => results.map(pick);
  const lcpMs = middle(of((result) => result.lcpMs));
  const typical = results.find((result) => result.lcpMs === lcpMs) ?? results[0];
  if (typical === undefined) throw new Error('Nothing was measured.');

  // The report of the typical run is kept under the page's own name.
  const reportFile = join(lighthouseDir, `${name}.${formFactor}.html`);
  renameSync(typical.reportFile, reportFile);
  for (const other of results) if (other !== typical) rmSync(other.reportFile, { force: true });

  const all = (category: keyof Measured['failing']): string[] => [
    ...new Set(results.flatMap((result) => result.failing[category])),
  ];
  return {
    // Of the typical run, with its machine speed, so the two say which phone it was.
    slowdown: typical.slowdown,
    machineSpeed: typical.machineSpeed,
    retaken: thrownAway.length,
    lcpMs,
    tbtMs: middle(of((result) => result.tbtMs)),
    performance: middle(of((result) => result.performance)),
    cls: Math.max(...of((result) => result.cls)),
    accessibility: Math.min(...of((result) => result.accessibility)),
    bestPractices: Math.min(...of((result) => result.bestPractices)),
    failing: {
      accessibility: all('accessibility'),
      'best-practices': all('best-practices'),
      seo: all('seo'),
    },
    reportFile,
  };
}

/**
 * Measures one page once. `phone` is Lighthouse's default, a mid-range phone on
 * a slow 4G connection, with this machine's processor slowed by `slowdown`.
 * `desktop` is its preset for a wired laptop, and is measured as this machine.
 */
async function measure(
  chrome: LaunchedChrome,
  url: string,
  formFactor: FormFactor,
  name: string,
  slowdown?: number,
): Promise<Measured> {
  const result = await lighthouse(
    url,
    {
      port: chrome.port,
      output: 'html',
      logLevel: 'error',
      // Only this one number of the phone's settings is changed. The rest stay Lighthouse's own.
      ...(slowdown === undefined ? {} : { throttling: { cpuSlowdownMultiplier: slowdown } }),
    },
    formFactor === 'desktop' ? desktopConfig : undefined,
  );
  if (result === undefined) throw new Error('Lighthouse returned nothing.');
  const report = result.lhr;
  if (report.runtimeError !== undefined) {
    throw new Error(`Lighthouse could not load ${url}: ${report.runtimeError.message}`);
  }

  mkdirSync(lighthouseDir, { recursive: true });
  const reportFile = join(lighthouseDir, `${name}.${formFactor}.html`);
  writeFileSync(reportFile, String(result.report));

  const numeric = (audit: string): number => report.audits[audit]?.numericValue ?? Number.NaN;
  const score = (category: string): number => report.categories[category]?.score ?? 0;
  return {
    slowdown: Number(report.configSettings.throttling.cpuSlowdownMultiplier.toFixed(2)),
    retaken: 0,
    lcpMs: Math.round(numeric('largest-contentful-paint')),
    cls: Number(numeric('cumulative-layout-shift').toFixed(3)),
    tbtMs: Math.round(numeric('total-blocking-time')),
    performance: score('performance'),
    accessibility: score('accessibility'),
    bestPractices: score('best-practices'),
    machineSpeed: Math.round(report.environment.benchmarkIndex),
    failing: {
      accessibility: failing(report, 'accessibility'),
      'best-practices': failing(report, 'best-practices'),
      seo: failing(report, 'seo'),
    },
    reportFile,
  };
}
