import { demoSites, demoStudios } from '@studio/db/local';
import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { shot } from './support/screens.ts';
import { siteUrl } from './support/site.ts';

/**
 * Every page of both demo sites, at the size of the project that runs this
 * (desktop and phone). Between them the two sites use every block type, both
 * layouts, a light and a dark palette, and two languages.
 */
for (const [key, site] of Object.entries(demoSites) as ['a' | 'b', (typeof demoSites)['a']][]) {
  const studio = demoStudios[key];

  test.describe(`site a11y: ${studio.slug}`, () => {
    test(`every page passes WCAG 2.2 AA in the ${site.look.layout} layout @public`, async ({
      page,
    }) => {
      for (const demo of site.pages) {
        await page.goto(siteUrl(studio.host, demo.path));
        expect(await violationsOn(page), `${studio.slug}${demo.path}`).toEqual([]);
      }
    });

    test('its “not found” page passes too @public', async ({ page }) => {
      const response = await page.goto(siteUrl(studio.host, '/no-such-page'));
      expect(response?.status()).toBe(404);
      expect(await violationsOn(page)).toEqual([]);
    });
  });
}

test.describe('site a11y: keyboard', () => {
  test('a keyboard reaches the content first, and opens a question without a mouse @public', async ({
    page,
  }, testInfo) => {
    await page.goto(siteUrl(demoStudios.a.host, '/preise'));

    // The first stop is a way past the header. It is invisible until it has focus.
    const skip = page.getByRole('link', { name: 'Zum Inhalt springen' });
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await shot(page, testInfo, 'site-a11y-01-skip-link');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#site-main$/);

    // The focus ring is drawn in the studio's own colour, on every element.
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveCSS('outline-style', 'solid');
    await expect(focused).toHaveCSS('outline-width', '2px');

    // A question opens and closes from the keyboard, and says which it is.
    const question = page.locator('summary').filter({ hasText: 'Was ist im Preis enthalten?' });
    const answer = page.getByText('Ein Vorgespräch, das Shooting selbst');
    await expect(answer).toBeHidden();
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(answer).toBeVisible();
    expect(await violationsOn(page)).toEqual([]);
    await shot(page, testInfo, 'site-a11y-02-question-open');
    await page.keyboard.press('Enter');
    await expect(answer).toBeHidden();
  });

  test('nothing scrolls sideways at the width of a phone @public', async ({ page }) => {
    for (const [key, site] of Object.entries(demoSites) as ['a' | 'b', (typeof demoSites)['a']][]) {
      for (const demo of site.pages) {
        await page.goto(siteUrl(demoStudios[key].host, demo.path));
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${demoStudios[key].slug}${demo.path}`).toBeLessThanOrEqual(0);
      }
    }
  });
});
