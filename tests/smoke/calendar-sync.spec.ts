import { expect, test, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/**
 * A studio's Google calendar (ADR 0048), against the stand-in the fixtures
 * serve on `google.localhost`: it lets the owner in at once and says every day
 * is busy from 12:00 to 13:00 UTC. No test ever asks Google.
 */
const timesOn = async (visitor: Page, url: string): Promise<string[]> => {
  // Without the `#` part: to the same address with one, a browser only scrolls, and loads nothing.
  await visitor.goto(url.split('#')[0] ?? url);
  const block = visitor.locator('[data-block="booking"]');
  const labels = block.locator('label').filter({ has: visitor.locator('input[type="radio"]') });
  await expect(labels.first()).toBeVisible();
  return (await labels.allInnerTexts()).map((label) => label.trim());
};

test.describe('calendar sync', () => {
  test.describe.configure({ timeout: 150_000 });

  test('an owner connects a Google calendar, and its busy hour cannot be booked until it is disconnected', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });

    // The second day with free times, as a visitor sees it before anything is connected.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host, site.book.path));
    await visitor
      .locator('[data-block="booking"]')
      .getByRole('link', { name: /Portrait session/ })
      .click();
    await visitor
      .getByRole('navigation', { name: 'Days with free times' })
      .getByRole('link')
      .nth(1)
      .click();
    const day = visitor.url();
    const before = await timesOn(visitor, day);

    await page.goto(`/studio/${studio.slug}/calendar/booking`);
    await page.getByRole('button', { name: 'Connect Google Calendar' }).scrollIntoViewIfNeeded();
    await shot(page, testInfo, 'calendar-sync-01-not-connected');

    // Off to the stand-in, which lets the owner in and sends them back at once.
    await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
    await expect(page).toHaveURL(/calendar\/booking\?calendar=connecting$/);
    // The job exchanges the code and reads the calendar; the page says so once it has.
    await expect(async () => {
      await page.reload();
      await expect(page.getByText(/^Connected\. Last read/)).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible();
    await shot(page, testInfo, 'calendar-sync-02-connected');

    // One hour of that day is busy in Google, so one time fewer can be booked.
    const during = await timesOn(visitor, day);
    expect(during.length).toBe(before.length - 1);
    expect(before.filter((time) => !during.includes(time))).toHaveLength(1);
    await shot(visitor, testInfo, 'calendar-sync-03-the-busy-hour-is-gone');

    // Disconnected, the busy times are forgotten at once.
    await page.getByRole('button', { name: 'Disconnect' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('The busy times read from it are forgotten at once');
    await shot(page, testInfo, 'calendar-sync-04-disconnect');
    await dialog.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByText('Google Calendar was disconnected.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect Google Calendar' })).toBeVisible();
    expect(await timesOn(visitor, day)).toEqual(before);
    await visitor.context().close();
  });
});
