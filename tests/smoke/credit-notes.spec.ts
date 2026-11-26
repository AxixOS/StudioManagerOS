import { expect, test, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, openIssue, seedInvoicing } from './support/invoicing.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/** A new draft invoice for the seeded client with one line, saved. */
async function draftInvoice(page: Page, slug: string, day: string, price: string): Promise<void> {
  await page.goto(`/studio/${slug}/invoices`);
  await page.getByRole('button', { name: 'New invoice' }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  await page.getByLabel('Client', { exact: true }).selectOption({ label: FIXTURE.client });
  await page.getByLabel('Language of the document').selectOption('en');
  await page.getByLabel('Date of the service').fill(day);
  await page.getByRole('button', { name: 'Add a line' }).click();
  await page.getByLabel('Description of line 1').fill('Wedding reportage');
  await page.getByLabel('Unit price of line 1').fill(price);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Everything it must state is there.')).toBeVisible();
}

async function approveIssue(page: Page, button: string): Promise<string> {
  const confirm = await openIssue(page, button);
  const number = (await confirm.getByText(/^(K-)?\d{4}-\d{4}$/).innerText()).trim();
  await confirm.getByRole('button', { name: 'Approve & issue' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(number);
  return number;
}

test.describe('credit notes', () => {
  test.describe.configure({ timeout: 180_000 });

  test('an issued invoice is corrected by a numbered credit note, never by more than is left, and paid for the rest', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    await draftInvoice(page, studio.slug, seeded.sessionDay, '1200');
    const invoice = await approveIssue(page, 'Issue invoice');
    const invoiceUrl = page.url();

    // A credit note starts from the invoice's own lines; here it takes off 200.00.
    await page.getByRole('button', { name: 'Correct with a credit note' }).click();
    await expect(page).not.toHaveURL(invoiceUrl);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Credit note: draft');
    await expect(page.getByLabel('Unit price of line 1')).toHaveValue('1200.00');
    await page.getByLabel('Unit price of line 1').fill('200');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('article.doc')).toContainText(`Corrects invoice ${invoice}`);
    await shot(page, testInfo, 'credit-notes-01-draft');
    const credit = await approveIssue(page, 'Issue credit note');
    expect(credit).toMatch(/^K-\d{4}-0001$/);
    await expect(page.locator('article.doc')).toContainText(`Credit note ${credit}`);
    await shot(page, testInfo, 'credit-notes-02-issued');

    // The invoice knows it: 1,000.00 is still owed.
    await page.goto(invoiceUrl);
    await expect(page.getByRole('link', { name: credit })).toBeVisible();
    await expect(page.getByText('Unpaid', { exact: true })).toBeVisible();

    // A second correction may not take off more than the 1,000.00 that is left.
    await page.getByRole('button', { name: 'Correct with a credit note' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Credit note: draft');
    await page.getByRole('button', { name: 'Issue credit note' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'no more than is left on the invoice' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Remove draft' }).click();
    await expect(page).toHaveURL(new RegExp(`/studio/${studio.slug}/invoices$`));

    // Paid for the rest, by bank transfer: the invoice is settled.
    await page.goto(invoiceUrl);
    await page.getByRole('button', { name: 'Record a payment' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Amount in EUR')).toHaveValue('1000.00');
    await dialog.getByRole('button', { name: 'Record it' }).click();
    await expect(page.getByText('The payment was recorded.')).toBeVisible();
    await expect(page.getByText('Paid', { exact: true })).toBeVisible();
    await shot(page, testInfo, 'credit-notes-03-settled');
  });
});
