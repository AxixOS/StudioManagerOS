import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { emailsTo, waitForEmail } from './support/mailbox.ts';
import { bookOnSite, deliveryOf, makeSequence, makeTemplate } from './support/messages.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * Phase 17's first line (ADR 0059): a new booking starts a sequence whose
 * first email arrives on time. The step is one minute after the booking, on
 * the real clock: it must not arrive before that minute, and must arrive soon
 * after it, with an address a reply files back. Its marketing step reaches the
 * client who booked, and its link unsubscribes her with one press.
 */
test.describe('sequences', () => {
  test.describe.configure({ timeout: 900_000 });

  test('a booking starts a sequence whose first email arrives on time, and a marketing step can be unsubscribed', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });
    const client = `mia.lang.${studio.slug}@example.org`;

    await makeTemplate(page, studio.slug, {
      name: 'Welcome',
      kind: 'service',
      subject: 'See you soon, [Client First Name]',
      body: 'Hello [Client First Name],\n\nWe look forward to your [Session Type] on [Session Date].',
    });
    await makeTemplate(page, studio.slug, {
      name: 'Next portrait',
      kind: 'marketing',
      subject: 'Another portrait, [Client First Name]?',
      body: 'Hello [Client First Name],\n\nShall we book another session?',
    });
    await makeSequence(page, studio.slug, {
      name: 'After a booking',
      steps: [
        { template: 'Welcome', minutes: 1 },
        { template: 'Next portrait', minutes: 1 },
      ],
    });
    await shot(page, testInfo, 'sequences-01-editor');
    expect(await violationsOn(page)).toEqual([]);

    // Switching it on is the owner's approval, the standing approval of every step.
    await page.getByRole('button', { name: 'Switch on' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('After a booking');
    await shot(page, testInfo, 'sequences-02-switch-on');
    await confirm.getByRole('button', { name: 'Switch on' }).click();
    await expect(page.getByText('On: its emails go out.')).toBeVisible();

    const bookedAt = await bookOnSite(browser, site, { name: 'Mia Lang', email: client });

    // Not before its minute.
    await page.waitForTimeout(Math.max(0, bookedAt + 40_000 - Date.now()));
    const early = await emailsTo(page.request, client);
    expect(early.some((message) => message.Subject.startsWith('See you soon'))).toBe(false);

    // And soon after it, from the studio, with the address a reply files back. A send wakes in its
    // own job; under a full suite's load that can be late, and the sweep every five minutes is the
    // net (ADR 0059). So the test waits as long as the bound it holds the email to: seven minutes.
    const welcome = await waitForEmail(
      page.request,
      client,
      'See you soon, Mia',
      bookedAt + 7 * 60_000 - Date.now(),
      false,
    );
    expect(welcome.text).toContain('We look forward to your Portrait session on');
    const { receivedAt, replyTo } = await deliveryOf(page.request, welcome.id);
    expect(receivedAt).toBeGreaterThanOrEqual(bookedAt + 55_000);
    expect(receivedAt).toBeLessThan(bookedAt + 7 * 60_000);
    expect(replyTo).toMatch(/^reply\+[a-z0-9]{26}@inbound\.localhost$/);

    // She booked, so she is a client: the marketing step reaches her, and stops at one press.
    const offer = await waitForEmail(page.request, client, 'Another portrait, Mia?', 7 * 60_000);
    expect(offer.link).toMatch(/\/_portal\/unsubscribe\/[a-z0-9]{26}$/);
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(offer.link);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Unsubscribe');
    await shot(visitor, testInfo, 'sequences-03-unsubscribe');
    expect(await violationsOn(visitor)).toEqual([]);
    await visitor.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(visitor.getByRole('status')).toContainText(
      'sends no more emails about its offers',
    );

    // The studio sees what the sequence sent. A send is sent first and recorded after (ADR 0059),
    // so the email can be in the inbox a moment before its row says so: the page is read again
    // until it does. It is drawn on the server, so waiting on it without a reload sees nothing new.
    const sends = page.getByRole('heading', { name: 'Sent and planned' }).locator('..');
    await expect
      .poll(
        async () => {
          await page.reload();
          return sends.getByText(/· sent$/).count();
        },
        { timeout: 60_000 },
      )
      .toBe(2);
    await expect(sends.getByText('Mia Lang', { exact: false })).toHaveCount(2);
    await shot(page, testInfo, 'sequences-04-sent');
  });
});
