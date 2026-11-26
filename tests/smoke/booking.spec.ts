import { expect, test, type Page } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/** Nobody fills a form in under 2.5 seconds (ADR 0045). */
async function likeAPerson(visitor: Page, loadedAt: number): Promise<void> {
  const waited = Date.now() - loadedAt;
  if (waited < 3_000) await visitor.waitForTimeout(3_000 - waited);
}

test.describe('booking', () => {
  test.describe.configure({ timeout: 150_000 });

  test('a visitor books a free time on the site, becomes a client, is in the calendar, and the confirmation arrives', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host, site.book.path));
    const block = visitor.locator('[data-block="booking"]');
    expect(await violationsOn(visitor)).toEqual([]);
    await block.getByRole('link', { name: /Portrait session/ }).click();
    const days = visitor
      .getByRole('navigation', { name: 'Days with free times' })
      .getByRole('link');
    await expect(days.first()).toBeVisible();
    await shot(visitor, testInfo, 'booking-01-the-days');
    // Three days ahead (the studio is open every day): past the notice, and far enough that the
    // client may still change it themselves, so the confirmation carries the link.
    await days.nth(3).click();
    // The day booked, read now: after booking, the address no longer names it.
    await expect(visitor).toHaveURL(/[?&]day=\d{4}-\d{2}-\d{2}/);
    const day = new URL(visitor.url()).searchParams.get('day') ?? '';
    const loadedAt = Date.now();
    const times = block.locator('label').filter({ has: visitor.locator('input[type="radio"]') });
    const chosen = (await times.nth(1).innerText()).trim();
    await times.nth(1).click();
    await block.getByLabel('Name').fill('Sam Sample');
    const client = `sam.sample.${studio.slug}@example.org`;
    await block.getByLabel('Email').fill(client);
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'booking-02-a-time-and-a-name');
    await likeAPerson(visitor, loadedAt);
    await block.getByRole('button', { name: 'Book' }).click();
    await expect(visitor.getByRole('status')).toHaveText(site.book.thanks);
    await shot(visitor, testInfo, 'booking-03-booked');

    // The client hears of it, with a link to manage it on the studio's own site; the owner too.
    const confirmation = await waitForEmail(page.request, client, 'Booked: Portrait session');
    expect(confirmation.text).toContain(chosen.replace(/^0/, ''));
    expect(confirmation.text).toMatch(
      new RegExp(`${site.host.replace('.', '\\.')}:\\d+/_booking/[A-Za-z0-9_-]{43}`),
    );
    await page.goto(confirmation.viewUrl);
    await shot(page, testInfo, 'booking-04-the-confirmation');
    const notice = await waitForEmail(page.request, email, 'New booking: Sam Sample');

    // The owner finds the booking in the calendar, and the booker as a client.
    await page.goto(notice.link);
    await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
    await page.goto(`/studio/${studio.slug}/calendar?week=${day}`);
    const entry = page.getByRole('listitem').filter({ hasText: 'Portrait session: Sam Sample' });
    await expect(entry).toContainText(chosen);
    await expect(entry).toContainText('Booked online');
    await shot(page, testInfo, 'booking-05-in-the-calendar');
    await entry.getByRole('link', { name: 'Sam Sample' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sam Sample');
    await expect(page.getByText('Booked online')).toBeVisible();
    await shot(page, testInfo, 'booking-06-a-new-client');
    await visitor.context().close();
  });
});
