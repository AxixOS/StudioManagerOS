import { expect, test, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { emailsTo, waitForEmail } from './support/mailbox.ts';

/** Waits until an email whose subject starts so has arrived for `to`: one without a link too. */
const arrived = (page: Page, to: string, subject: string) =>
  expect
    .poll(
      async () =>
        (await emailsTo(page.request, to)).some((mail) => mail.Subject.startsWith(subject)),
      {
        timeout: 20_000,
      },
    )
    .toBe(true);
import { shot } from './support/screens.ts';
import { seedSite, siteUrl, type SeededSite } from './support/site.ts';

/** Opens the times of the `nth` day with free times, and fills in a booker. Returns when the form was drawn. */
async function openDay(
  visitor: Page,
  site: SeededSite,
  nth: number,
  email: string,
): Promise<number> {
  await visitor.goto(siteUrl(site.host, `${site.book.path}?type=portrait-session#booking`));
  await visitor
    .getByRole('navigation', { name: 'Days with free times' })
    .getByRole('link')
    .nth(nth)
    .click();
  const loadedAt = Date.now();
  const block = visitor.locator('[data-block="booking"]');
  await block.getByLabel('Name').fill('Robin Example');
  await block.getByLabel('Email').fill(email);
  return loadedAt;
}

async function send(visitor: Page, loadedAt: number): Promise<void> {
  const waited = Date.now() - loadedAt;
  if (waited < 3_000) await visitor.waitForTimeout(3_000 - waited);
  await visitor.locator('[data-block="booking"]').getByRole('button', { name: 'Book' }).click();
}

test.describe('booking rules', () => {
  test.describe.configure({ timeout: 180_000 });

  test('the server refuses a time that is not free, whatever the request says, and one time is booked once', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });

    // A request for three in the morning, made up in the page: the studio is closed then.
    const forger = await (await browser.newContext()).newPage();
    const forgedAt = await openDay(forger, site, 1, `forger.${studio.slug}@example.org`);
    const first = forger.locator('input[type="radio"]').first();
    const moment = await first.getAttribute('value');
    await first.evaluate(
      (input: HTMLInputElement, value) => {
        input.value = value;
      },
      `${(moment ?? '').slice(0, 10)}T03:00:00.000Z`,
    );
    await forger.locator('[data-block="booking"] fieldset label').first().click();
    const refused = forger.waitForResponse((response) => response.request().method() === 'POST');
    await send(forger, forgedAt);
    expect((await refused).status()).toBe(409);
    await expect(forger.getByRole('alert')).toContainText('just been booked by somebody else');
    await shot(forger, testInfo, 'booking-rules-01-a-made-up-time-is-refused');

    // Two visitors see the same free time; the first to book gets it.
    const one = await (await browser.newContext()).newPage();
    const two = await (await browser.newContext()).newPage();
    const oneAt = await openDay(one, site, 2, `one.${studio.slug}@example.org`);
    const twoAt = await openDay(two, site, 2, `two.${studio.slug}@example.org`);
    await one
      .locator('[data-block="booking"] label')
      .filter({ hasText: /^\s*10:00\s*$/ })
      .click();
    await two
      .locator('[data-block="booking"] label')
      .filter({ hasText: /^\s*10:00\s*$/ })
      .click();
    await send(one, oneAt);
    await expect(one.getByRole('status')).toHaveText(site.book.thanks);
    await send(two, twoAt);
    await expect(two.getByRole('alert')).toContainText('just been booked by somebody else');
    // The times are shown again, without the one that is gone, and what was typed is kept.
    await expect(
      two.locator('[data-block="booking"] label').filter({ hasText: /^\s*10:00\s*$/ }),
    ).toHaveCount(0);
    await expect(two.locator('[data-block="booking"]').getByLabel('Email')).toHaveValue(
      `two.${studio.slug}@example.org`,
    );
    await shot(two, testInfo, 'booking-rules-02-taken-meanwhile');

    // Nothing was booked for the forger or the second visitor.
    await page.goto(`/studio/${studio.slug}/clients`);
    await expect(page.getByRole('link', { name: /Robin Example/ })).toHaveCount(1);
    for (const context of [forger, one, two]) await context.context().close();
  });

  test('a client moves and cancels their own booking by the link in the confirmation', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });
    const client = `mover.${studio.slug}@example.org`;
    const visitor = await (await browser.newContext()).newPage();
    // A day well beyond the 48 hours before which a booking can no longer be changed by its link.
    const loadedAt = await openDay(visitor, site, 5, client);
    await visitor
      .locator('[data-block="booking"] label')
      .filter({ has: visitor.locator('input[type="radio"]') })
      .first()
      .click();
    await send(visitor, loadedAt);
    await expect(visitor.getByRole('status')).toHaveText(site.book.thanks);

    const confirmation = await waitForEmail(page.request, client, 'Booked: Portrait session');
    await visitor.goto(confirmation.link);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Booking');
    await expect(visitor.getByText('It can be moved or cancelled here until')).toBeVisible();
    await shot(visitor, testInfo, 'booking-rules-03-the-clients-link');

    // Moved to another day: the client is told.
    await visitor.locator('section a[href*="day="]').nth(6).click();
    await visitor.locator('form label').first().click();
    await visitor.getByRole('button', { name: 'Move' }).click();
    await expect(visitor.getByRole('status')).toHaveText(
      'The booking has moved. A confirmation is on its way by email.',
    );
    await arrived(page, client, 'Moved: Portrait session');

    // Cancelling asks once more, then frees the time.
    await visitor.getByRole('link', { name: 'Cancel the booking' }).click();
    await expect(
      visitor.getByText('Cancel this booking? The time becomes free for others.'),
    ).toBeVisible();
    await shot(visitor, testInfo, 'booking-rules-04-cancelling-asks');
    await visitor.getByRole('button', { name: 'Yes, cancel' }).click();
    await expect(visitor.getByRole('status')).toHaveText(
      'The booking is cancelled. A confirmation is on its way by email.',
    );
    await expect(visitor.getByText('Cancelled.', { exact: true })).toBeVisible();
    await arrived(page, client, 'Cancelled: Portrait session');

    // A made-up link opens nothing.
    const made = await visitor.goto(siteUrl(site.host, `/_booking/${'x'.repeat(43)}`));
    expect(made?.status()).toBe(404);
    await expect(visitor.getByText('This link opens no booking.', { exact: false })).toBeVisible();
    await visitor.context().close();
  });
});
