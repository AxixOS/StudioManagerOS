import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { showLazyPictures } from './screens.ts';

/** WCAG 2.2 at level AA, with everything it builds on (non-negotiable 12). */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** What axe finds wrong on the page as it is now: each rule with the elements that break it. */
export async function violationsOn(page: Page): Promise<string[]> {
  await showLazyPictures(page);
  // A toast that is still fading in is half transparent, and its contrast is measured against what
  // shows through it: the contracts test failed so once, right after "Save". What moves is let
  // finish first; something that moves for ever (a spinner) is not waited for.
  await page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every(
            (animation) =>
              animation.playState !== 'running' ||
              animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
          ),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => undefined);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
  return violations.map(
    (violation) =>
      `${violation.id} (${violation.impact ?? 'unknown'}): ${violation.nodes
        .map((node) => node.target.join(' '))
        .join(' | ')}`,
  );
}
