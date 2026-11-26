import { expect, test } from '@playwright/test';
import { stickingOutOnAPhone } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

test.describe('calendar', () => {
  test.describe.configure({ timeout: 150_000 });

  test('a studio sets what can be booked and when, blocks a day, and keeps its calendar by hand', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });
    const base = `/studio/${studio.slug}/calendar`;

    // A second booking type, with a price.
    await page.goto(base);
    await page.getByRole('link', { name: 'Booking setup' }).click();
    await page.getByRole('button', { name: 'Add a booking type' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Mini session');
    await dialog.getByLabel('Length in minutes').fill('20');
    await dialog.getByLabel('A time every … minutes').fill('30');
    await dialog.getByLabel(/^Price in EUR/).fill('65');
    await shot(page, testInfo, 'calendar-01-a-booking-type');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Mini session is saved.')).toBeVisible();
    await expect(page.getByText('20 minutes · can be changed until 48 hours before')).toBeVisible();

    // Closed on Sundays from now on.
    await page.getByRole('checkbox', { name: 'Sunday' }).uncheck();
    await page.getByRole('button', { name: 'Save the hours' }).click();
    await expect(page.getByText('The weekly hours are saved.')).toBeVisible();

    // The whole of the day after tomorrow is blocked; the site offers it no more.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host, `${site.book.path}?type=mini-session`));
    const days = visitor
      .getByRole('navigation', { name: 'Days with free times' })
      .getByRole('link');
    const offered = await days.evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('day')),
    );
    const blockedDay =
      offered.find(
        (day) =>
          day !== null &&
          new Date(`${day}T12:00:00Z`).getUTCDay() !== 0 &&
          day > (offered[0] ?? ''),
      ) ?? '';
    await page.getByLabel('From', { exact: true }).fill(`${blockedDay}T00:00`);
    await page.getByLabel('Until', { exact: true }).fill(`${blockedDay}T23:59`);
    await page.getByLabel('Note (optional)').fill('Wedding elsewhere');
    await page.getByRole('button', { name: 'Block this time' }).click();
    await expect(page.getByText('The time is blocked.')).toBeVisible();
    await expect(page.getByText('Wedding elsewhere')).toBeVisible();
    await shot(page, testInfo, 'calendar-02-hours-and-a-blocked-day');
    expect(await stickingOutOnAPhone(page)).toBe(0);
    await visitor.reload();
    const now = await days.evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('day')),
    );
    expect(now).not.toContain(blockedDay);
    expect(now.every((day) => new Date(`${day ?? ''}T12:00:00Z`).getUTCDay() !== 0)).toBe(true);

    // An appointment by hand, in the blocked day's week, then cancelled after asking.
    await page.goto(`${base}?week=${blockedDay}`);
    await expect(page.getByText('Blocked · Wedding elsewhere')).toBeVisible();
    await page.getByRole('button', { name: 'Add an appointment' }).click();
    const add = page.getByRole('dialog');
    await add.getByLabel('What').fill('Location scout at the quay');
    await add.getByLabel('Day').fill(blockedDay);
    await add.getByLabel('From').fill('14:00');
    await add.getByLabel('Until').fill('15:30');
    await add.getByRole('button', { name: 'Save' }).click();
    // In the calendar itself: a toast is a list item too.
    const entry = page
      .getByRole('main')
      .getByRole('listitem')
      .filter({ hasText: 'Location scout at the quay' });
    await expect(entry).toContainText('14:00–15:30');
    await shot(page, testInfo, 'calendar-03-the-week');
    await entry.getByRole('button', { name: 'Cancel Location scout at the quay' }).click();
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('The time becomes free again.');
    await shot(page, testInfo, 'calendar-04-cancelling-asks');
    await ask.getByRole('button', { name: 'Cancel it' }).click();
    await expect(entry).toContainText('Cancelled');
    expect(await stickingOutOnAPhone(page)).toBe(0);
    await visitor.context().close();
  });
});
