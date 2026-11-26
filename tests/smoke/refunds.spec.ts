import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, seedInvoicing } from './support/invoicing.ts';
import { waitForEmail } from './support/mailbox.ts';
import {
  connectStripe,
  issueFromBooking,
  PAYING_CARD,
  payWith,
  sendToClient,
} from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * A refund (ADR 0051): a person approves an amount, never more than is left;
 * the stand-in for Stripe gives it back, and a numbered credit note for the
 * same amount follows under the same approval.
 */
test.describe('refunds', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a card payment is partly refunded, never by more than is left, and a credit note for it is issued', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const client = `eva.huber.${studio.slug}@example.org`;
    await connectStripe(page, studio.slug);
    const number = await issueFromBooking(page, studio.slug, seeded.sessionDay);
    const invoiceUrl = page.url();
    await sendToClient(page, client);
    const sent = await waitForEmail(
      page.request,
      client,
      `Invoice ${number} from ${FIXTURE.businessName}`,
    );

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(sent.link);
    await visitor.getByRole('button', { name: 'Pay €180.00 by card' }).click();
    await payWith(visitor, PAYING_CARD);
    await expect(visitor.getByRole('status')).toHaveText('Paid. Nothing is open on this invoice.', {
      timeout: 30_000,
    });
    await visitor.context().close();

    // More than was paid is refused before anything is proposed.
    await page.goto(invoiceUrl);
    await page.getByRole('button', { name: 'Refund' }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Amount in EUR')).toHaveValue('180.00');
    await form.getByLabel('Amount in EUR').fill('180.01');
    await form.getByRole('button', { name: 'Continue' }).click();
    await expect(
      form.getByText('No more than is left of the payment, and of the invoice.'),
    ).toBeVisible();

    // 40.00 back, approved as a charge.
    await form.getByLabel('Amount in EUR').fill('40');
    await shot(page, testInfo, 'refunds-01-the-amount');
    await form.getByRole('button', { name: 'Continue' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('€40.00');
    await shot(page, testInfo, 'refunds-02-approve');
    await confirm.getByRole('button', { name: 'Approve & refund' }).click();
    await expect(page.getByText('The refund is on its way.')).toBeVisible();

    // The stand-in gives it back at once; the credit note follows under the same approval.
    // The job records the refund, then issues the note: each can show before the other has.
    const note = page.getByRole('heading', { name: 'Credit notes', level: 3 }).locator('..');
    await expect(async () => {
      await page.reload();
      await expect(page.getByText('€40.00 · given back')).toBeVisible({ timeout: 1_000 });
      await expect(note.getByRole('link', { name: /^K-\d{4}-0001$/ })).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(note).toContainText('€40.00');
    // 180.00 less 40.00 credited is owed, and 180.00 less 40.00 given back was paid: settled.
    await expect(page.getByText('Paid', { exact: true })).toBeVisible();
    await shot(page, testInfo, 'refunds-03-credited');

    await note.getByRole('link', { name: /^K-\d{4}-0001$/ }).click();
    await expect(page.locator('article.doc')).toContainText(`Corrects invoice ${number}`);
    await expect(page.locator('article.doc')).toContainText('Refund of the payment of');
    await shot(page, testInfo, 'refunds-04-the-credit-note');
  });
});
