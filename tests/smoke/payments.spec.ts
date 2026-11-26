import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, seedInvoicing } from './support/invoicing.ts';
import { waitForEmail } from './support/mailbox.ts';
import {
  connectStripe,
  DECLINED_CARD,
  issueFromBooking,
  PAYING_CARD,
  payWith,
  resend,
  sendToClient,
  standInEvents,
} from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * The money path (ADR 0051). It stays in the suite for good: booking, invoice,
 * the client's link, a test card at the stand-in for Stripe, the webhook, one
 * payment of what was captured, and the receipt. Replaying the event and
 * reloading the page the client came back to change nothing.
 */
test.describe('payments', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a booked session is invoiced, paid by card through the client’s link, recorded once, and the receipt arrives', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const client = `eva.huber.${studio.slug}@example.org`;

    // The owner connects the studio's own account and switches receipts on.
    await page.goto(`/studio/${studio.slug}/invoices/payments`);
    await shot(page, testInfo, 'payments-01-not-connected');
    await connectStripe(page, studio.slug);
    // The page has just reloaded itself; a press before it is ready does nothing, so again.
    const approveReceipts = page.getByRole('alertdialog');
    await expect(async () => {
      await page.getByRole('button', { name: 'Switch receipts on' }).click();
      await expect(approveReceipts).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await approveReceipts.getByRole('button', { name: 'Approve & switch on' }).click();
    // The status line on the page, not the toast that says the same.
    await expect(
      page.locator('#content').getByText('Receipts are on.', { exact: true }),
    ).toBeVisible();
    await shot(page, testInfo, 'payments-02-connected');

    // The booked session becomes an invoice, and it goes to the client with its link.
    const number = await issueFromBooking(page, studio.slug, seeded.sessionDay);
    const invoiceUrl = page.url();
    await sendToClient(page, client);
    const sent = await waitForEmail(
      page.request,
      client,
      `Invoice ${number} from ${FIXTURE.businessName}`,
    );
    expect(sent.text).toContain('€180.00 is still open');
    expect(sent.link).toMatch(
      new RegExp(`^http://${studio.slug}\\.localhost:\\d+/_invoice/[A-Za-z0-9_-]{43}$`),
    );

    // The client reads it on the studio's own site, and pays.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(sent.link);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(`Invoice ${number}`);
    await expect(visitor.getByText('Still open: €180.00')).toBeVisible();
    await shot(visitor, testInfo, 'payments-03-the-invoice');
    await visitor.getByRole('button', { name: 'Pay €180.00 by card' }).click();
    // A declined card changes nothing; the test card pays.
    await expect(visitor).toHaveURL(/\/pay\/cs_test_/);
    const session = new URL(visitor.url()).pathname.split('/').at(-1) ?? '';
    await payWith(visitor, DECLINED_CARD);
    await expect(visitor.getByRole('alert')).toHaveText('Your card was declined.');
    await shot(visitor, testInfo, 'payments-04-declined');
    await payWith(visitor, PAYING_CARD);
    await expect(visitor).toHaveURL(/\/_invoice\/[A-Za-z0-9_-]{43}\?paid=[0-9a-f-]{36}$/);
    await expect(visitor.getByRole('status')).toHaveText('Paid. Nothing is open on this invoice.', {
      timeout: 30_000,
    });
    await shot(visitor, testInfo, 'payments-05-paid');

    // Reloading the page the client came back to records nothing more.
    await visitor.reload();
    await expect(visitor.getByRole('status')).toHaveText('Paid. Nothing is open on this invoice.');

    // Stripe sends the same event again: still one payment.
    const helper = await (await browser.newContext()).newPage();
    const ours = (await standInEvents(helper)).find(
      (event) => event.type === 'checkout.session.completed' && event.objectId === session,
    );
    expect(ours?.delivered).toBe(true);
    if (ours === undefined) throw new Error('The stand-in sent no paid event.');
    expect(await resend(helper, ours.id)).toBe(true);

    // The receipt went out under the standing approval.
    const receipt = await waitForEmail(
      page.request,
      client,
      `Payment received: invoice ${number}`,
      20_000,
      false,
    );
    expect(receipt.text).toContain('received €180.00 by card');
    expect(receipt.text).toContain('Nothing more is open');
    await page.goto(receipt.viewUrl);
    await shot(page, testInfo, 'payments-06-the-receipt');

    // The studio sees exactly one payment, of what was captured, by card.
    await page.goto(invoiceUrl);
    await expect(page.getByText('Paid', { exact: true })).toBeVisible();
    const payments = page
      .getByRole('heading', { name: 'Payments', level: 3 })
      .locator('..')
      .getByRole('listitem');
    await expect(payments).toHaveCount(1);
    await expect(payments.first()).toContainText('€180.00 · card');
    await shot(page, testInfo, 'payments-07-recorded-once');
    await visitor.context().close();
    await helper.context().close();
  });
});
