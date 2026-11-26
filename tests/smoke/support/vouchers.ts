/**
 * The steps of selling a voucher (ADR 0052), as an owner and a buyer take them
 * in the browser: a product made in the admin, and an order in the shop on the
 * studio's site. Shared by `vouchers.spec.ts` and `coupons.spec.ts`. Every
 * buyer is invented, and payment goes to the stand-in for Stripe.
 */
import { expect, type Page } from '@playwright/test';

/** A value voucher offered at €50 and €100, made in the admin's dialog. */
export async function addGiftVoucher(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/vouchers`);
  await page.getByRole('button', { name: 'Add a voucher product' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Gift voucher');
  await dialog.getByLabel('Amounts in EUR').fill('50\n100');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The voucher product is saved.')).toBeVisible();
  await expect(page.getByText('€50.00 · €100.00 · no end date · on sale')).toBeVisible();
}

export interface Order {
  amount: string;
  buyerName: string;
  buyerEmail: string;
  coupon?: string;
}

/** Fills the shop's form for the gift voucher on `url`; the press is left to the test. */
export async function fillOrder(visitor: Page, url: string, order: Order): Promise<void> {
  await visitor.goto(url);
  await visitor.getByRole('link', { name: /Gift voucher/ }).click();
  await expect(visitor.getByRole('heading', { name: 'Buy: Gift voucher' })).toBeVisible();
  await visitor.getByText(order.amount, { exact: true }).click();
  await visitor.getByLabel('Name of the buyer').fill(order.buyerName);
  await visitor.getByLabel('Email of the buyer').fill(order.buyerEmail);
  if (order.coupon !== undefined) await visitor.getByLabel(/Coupon code/).fill(order.coupon);
}

/** Presses "Continue to payment" and waits for the stand-in's card page. */
export async function continueToPayment(visitor: Page): Promise<void> {
  await visitor.getByRole('button', { name: 'Continue to payment' }).click();
  // The order page sends the buyer on once the jobs app has made the checkout.
  await expect(visitor).toHaveURL(/\/pay\/cs_test_/, { timeout: 30_000 });
}

/** After paying: back on the order page, which waits for Stripe's word by reloading itself. */
export async function expectPaid(visitor: Page): Promise<void> {
  await expect(visitor).toHaveURL(/\/_voucher\/[A-Za-z0-9_.-]+/);
  await expect(
    visitor.getByText('Paid. The voucher is on its way by email, with its PDF.'),
  ).toBeVisible({ timeout: 40_000 });
}

/** The code as the email prints it. */
export const CODE = /\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/;
