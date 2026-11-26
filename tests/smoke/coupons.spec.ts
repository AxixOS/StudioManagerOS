import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { seedInvoicing } from './support/invoicing.ts';
import { connectStripe, PAYING_CARD, payWith } from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';
import { addGiftVoucher, continueToPayment, expectPaid, fillOrder } from './support/vouchers.ts';

/**
 * Coupons (ADR 0052): a code the studio makes takes its share off on the
 * server, whatever the form says, and a code that is used up or unknown is
 * refused with everything else the buyer typed kept.
 */
test.describe('coupons', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a coupon takes ten percent off once, and is refused when used up or unknown', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true, vouchers: true });
    await seedInvoicing(email, studio.slug);
    await connectStripe(page, studio.slug);
    await addGiftVoucher(page, studio.slug);

    // Ten percent off, once. The code is written one way, whatever was typed.
    await page.getByLabel('Code').fill('spring 10');
    await page.getByLabel('How much').fill('10');
    await page.getByLabel('How often it can be used (optional)').fill('1');
    await page.getByRole('button', { name: 'Add the coupon' }).click();
    await expect(page.getByText('The coupon is added.')).toBeVisible();
    await expect(page.getByText('SPRING10 · 10 % · used 0 of 1')).toBeVisible();
    await shot(page, testInfo, 'coupons-01-added');

    // The first buyer pays €90 for €100.
    const shop = siteUrl(site.host, site.book.path);
    const first = await (await browser.newContext()).newPage();
    await fillOrder(first, shop, {
      amount: '€100.00',
      buyerName: 'First Buyer',
      buyerEmail: `first.${studio.slug}@example.org`,
      coupon: 'Spring10',
    });
    await continueToPayment(first);
    await expect(first.getByRole('button', { name: 'Pay €90.00' })).toBeVisible();
    await shot(first, testInfo, 'coupons-02-ninety');
    await payWith(first, PAYING_CARD);
    await expectPaid(first);

    // The second finds it used up, and keeps what they typed.
    const second = await (await browser.newContext()).newPage();
    await fillOrder(second, shop, {
      amount: '€100.00',
      buyerName: 'Second Buyer',
      buyerEmail: `second.${studio.slug}@example.org`,
      coupon: 'SPRING10',
    });
    await second.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(second.getByText('This coupon has been used up.')).toBeVisible();
    await expect(second.getByLabel('Name of the buyer')).toHaveValue('Second Buyer');
    await expect(second).not.toHaveURL(/\/pay\//);
    await shot(second, testInfo, 'coupons-03-used-up');

    // A code the studio never made is refused the same way.
    await second.getByLabel(/Coupon code/).fill('NOSUCHCODE');
    await second.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(second.getByText('This coupon code is not valid.')).toBeVisible();

    await page.reload();
    await expect(page.getByText('SPRING10 · 10 % · used 1 of 1')).toBeVisible();
  });
});
