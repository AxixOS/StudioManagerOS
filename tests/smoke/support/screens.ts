/**
 * Step screenshots for Matt and for the YouTube series (CLAUDE.md, "Screenshots and live view").
 * Every smoke test calls `shot()` at each meaningful step. Files are named
 * `<feature>-NN-<step>.png` and sorted into `<screens>/<phase>/<feature>/`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, TestInfo } from '@playwright/test';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Where the machine that records the series keeps its recordings: named in
 * `.local/recordings-dir.txt`, outside the repository. Elsewhere, screenshots stay in the repo.
 */
const recordingsFile = join(repoRoot, '.local', 'recordings-dir.txt');
const RECORDINGS = existsSync(recordingsFile) ? readFileSync(recordingsFile, 'utf8').trim() : '';

const onRecordingMachine = RECORDINGS !== '' && existsSync(RECORDINGS);

export const screensRoot =
  process.env.SCREENS_DIR ??
  (onRecordingMachine
    ? join(RECORDINGS, 'screens')
    : fileURLToPath(new URL('../test-results/screens/', import.meta.url)));

function git(...args: string[]): string {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/** `phase-01-foundation` → `phase-01`. On any other branch, screenshots go to `unphased`. */
export function currentPhase(): string {
  const match = /^phase-\d\d/.exec(git('branch', '--show-current'));
  return match?.[0] ?? 'unphased';
}

export const reportDir = onRecordingMachine
  ? join(RECORDINGS, 'reports', currentPhase())
  : fileURLToPath(new URL('../playwright-report/', import.meta.url));

/**
 * Where the Lighthouse reports of a run are kept. Not inside the Playwright
 * report's folder: that one is emptied each time its report is written.
 */
export const lighthouseDir = onRecordingMachine
  ? join(RECORDINGS, 'reports', `${currentPhase()}-lighthouse`)
  : fileURLToPath(new URL('../test-results/lighthouse/', import.meta.url));

function currentCommit(): string {
  const hash = git('rev-parse', '--short', 'HEAD') || 'unknown';
  return git('status', '--porcelain') === '' ? hash : `${hash}+uncommitted`;
}

export interface ShotRecord {
  phase: string;
  feature: string;
  /** e.g. `health-01-status-page` */
  step: string;
  /** `desktop` (1440×900) or `phone` (390×844) */
  viewport: string;
  commit: string;
  capturedAt: string;
}

const STEP_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A picture far below the fold is loaded only when the reader comes near it,
 * and a full-page screenshot never scrolls: it would show empty frames. This
 * tells every picture on the page to load now, and waits until they are there.
 *
 * It never waits for ever. An earlier version scrolled down the page to wake
 * the pictures and then waited for each; with the whole suite running, one was
 * sometimes not woken, and the test hung until its time ran out. A picture
 * that has not arrived after ten seconds is left for the test itself to find.
 */
export async function showLazyPictures(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const pictures = [...document.images];
    for (const picture of pictures) picture.loading = 'eager';
    const arrived = Promise.all(
      pictures
        .filter((picture) => !picture.complete)
        .map(
          (picture) =>
            new Promise((resolve) => {
              picture.addEventListener('load', resolve, { once: true });
              picture.addEventListener('error', resolve, { once: true });
            }),
        ),
    );
    await Promise.race([arrived, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  });
}

/**
 * Whether a dialog is open on the page. The dimming behind a dialog covers the
 * window, not the page, so a picture of the whole page would show it dimmed
 * only where the window happened to be.
 */
async function dialogIsOpen(page: Page): Promise<boolean> {
  return page.locator('[role="dialog"], [role="alertdialog"], dialog[open]').first().isVisible();
}

/**
 * Saves a screenshot of the current step: the whole page, or just the window
 * while a dialog is open, which is what a person sees then.
 * `step` must be `<feature>-NN-<what>`, where `<feature>` is the spec file's name.
 */
/**
 * Waits until a page transition of the public site is over. A page reached by a
 * form that posts back to it fades from the old page to the new one, and a
 * picture taken during the fade shows both (found in Phase 12: the portal's
 * every press is such a form). Never longer than two seconds.
 */
export async function transitionsOver(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const fading = document
      .getAnimations()
      .filter((animation) =>
        ((animation.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith(
          '::view-transition',
        ),
      )
      .map((animation) => animation.finished.catch(() => undefined));
    await Promise.race([Promise.all(fading), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  });
}

export async function shot(page: Page, testInfo: TestInfo, step: string): Promise<void> {
  const feature = basename(testInfo.file).replace(/\.spec\.ts$/, '');
  if (!STEP_NAME.test(step) || !step.startsWith(`${feature}-`)) {
    throw new Error(`Screenshot step "${step}" must look like "${feature}-01-what-it-shows".`);
  }
  const phase = currentPhase();
  const viewport = testInfo.project.name;
  const file = join(screensRoot, phase, feature, `${step}.${viewport}.png`);
  mkdirSync(dirname(file), { recursive: true });
  await transitionsOver(page);
  await showLazyPictures(page);
  await page.screenshot({ path: file, fullPage: !(await dialogIsOpen(page)) });

  // One small sidecar per image, so parallel workers never write the same file.
  const record: ShotRecord = {
    phase,
    feature,
    step,
    viewport,
    commit: currentCommit(),
    capturedAt: new Date().toISOString(),
  };
  writeFileSync(file.replace(/\.png$/, '.json'), `${JSON.stringify(record, null, 2)}\n`);
}
