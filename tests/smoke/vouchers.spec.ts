import { expect, test } from '@playwright/test';
import { extractText, getDocumentProxy } from 'unpdf';
import { signUpWithStudio } from './support/flows.ts';
import { seedInvoicing } from './support/invoicing.ts';
import { attachmentsOf, waitForEmail } from './support/mailbox.ts';
import { connectStripe, issueFromBooking, PAYING_CARD, payWith } from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';
import {
  addGiftVoucher,
  CODE,
  continueToPayment,
  expectPaid,
  fillOrder,
} from './support/vouchers.ts';

/**
 * The voucher money path (ADR 0052). It stays in the suite for good: a voucher
 * bought on the studio's site with a test card at the stand-in for Stripe
 * arrives by email with the same code as its PDF, pays part of a booked
 * session's invoice, and has nothing left to pay a second time.
 */
test.describe('vouchers', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a voucher bought on the site arrives with the code of its PDF, pays an invoice, and cannot pay twice', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true, vouchers: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const buyer = `gift.buyer.${studio.slug}@example.org`;
    await connectStripe(page, studio.slug);

    // The studio offers a voucher of €50 or €100.
    await addGiftVoucher(page, studio.slug);
    await shot(page, testInfo, 'vouchers-01-product');

    // A visitor buys one of €100 in the shop on the booking page, and pays at the stand-in.
    const visitor = await (await browser.newContext()).newPage();
    await fillOrder(visitor, siteUrl(site.host, site.book.path), {
      amount: '€100.00',
      buyerName: 'Gift Buyer',
      buyerEmail: buyer,
    });
    await shot(visitor, testInfo, 'vouchers-02-order');
    await continueToPayment(visitor);
    await expect(visitor.getByRole('button', { name: 'Pay €100.00' })).toBeVisible();
    await shot(visitor, testInfo, 'vouchers-03-checkout');
    await payWith(visitor, PAYING_CARD);
    await expectPaid(visitor);
    await shot(visitor, testInfo, 'vouchers-04-paid');

    // The email carries the code, and the PDF it carries prints the same one.
    const mail = await waitForEmail(
      page.request,
      buyer,
      `Your voucher from ${studio.name}`,
      40_000,
      false,
    );
    const code = CODE.exec(mail.text)?.[0] ?? '';
    expect(code).not.toBe('');
    const files = await attachmentsOf(page.request, mail.id);
    expect(files.map((file) => [file.filename, file.contentType])).toEqual([
      [`Voucher-${code.slice(-4)}.pdf`, 'application/pdf'],
    ]);
    const pdf = await extractText(await getDocumentProxy(new Uint8Array(files[0]?.body ?? [])), {
      mergePages: true,
    });
    const printed = pdf.text.replace(/\s+/g, ' ');
    // The code is set with spaced letters, which the reader of the PDF reads as spaces.
    expect(printed.replace(/\s/g, '')).toContain(code);
    expect(printed).toContain('€100.00');
    await page.goto(mail.viewUrl);
    await shot(page, testInfo, 'vouchers-05-email');

    // The buyer's session is invoiced at €180, and the voucher pays €100 of it.
    await issueFromBooking(page, studio.slug, seeded.sessionDay);
    await page.getByRole('button', { name: 'Redeem a voucher' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Voucher code').fill(code.toLowerCase());
    await dialog.getByRole('button', { name: 'Check the code' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Gift voucher · €100.00 left');
    await shot(page, testInfo, 'vouchers-06-checked');
    await dialog.getByRole('button', { name: 'Redeem it' }).click();
    await expect(page.getByText('The voucher paid €100.00.')).toBeVisible();
    await expect(page.getByText('Partly paid', { exact: true })).toBeVisible();
    await shot(page, testInfo, 'vouchers-07-redeemed');

    // A second time, nothing is left on it, and it cannot be spent.
    await page.getByRole('button', { name: 'Redeem a voucher' }).click();
    const again = page.getByRole('dialog');
    await again.getByLabel('Voucher code').fill(code);
    await again.getByRole('button', { name: 'Check the code' }).click();
    await expect(again.getByRole('status')).toHaveText(
      'Gift voucher · €0.00 left · It cannot be used.',
    );
    await expect(again.getByRole('button', { name: 'Redeem it' })).toBeDisabled();
    await shot(page, testInfo, 'vouchers-08-spent');
    await again.getByRole('button', { name: 'Cancel' }).click();

    // The admin's list of vouchers sold says the same.
    await page.goto(`/studio/${studio.slug}/vouchers`);
    await expect(page.getByText('€0.00 left of €100.00 · spent · Gift Buyer')).toBeVisible();
    await shot(page, testInfo, 'vouchers-09-sold');
  });
});
