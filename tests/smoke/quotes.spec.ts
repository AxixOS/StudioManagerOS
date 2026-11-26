import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, openIssue, seedInvoicing } from './support/invoicing.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

test.describe('quotes', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a quote has its own series and a day it stands until, and becomes an invoice with its lines', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);

    await page.goto(`/studio/${studio.slug}/invoices`);
    await page.getByRole('button', { name: 'New quote' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Quote: draft');
    // A quote stands for thirty days unless the studio says otherwise.
    await expect(page.getByLabel('Quote valid until')).not.toHaveValue('');
    await page.getByLabel('Client', { exact: true }).selectOption({ label: FIXTURE.client });
    await page.getByLabel('Language of the document').selectOption('en');
    await page.getByLabel('Date of the service').fill(seeded.sessionDay);
    await page.getByRole('button', { name: 'Add a line' }).click();
    await page.getByLabel('Description of line 1').fill('Team portraits, half a day');
    await page.getByLabel('Unit price of line 1').fill('650');
    await page.getByRole('button', { name: 'Add a line' }).click();
    await page.getByLabel('Description of line 2').fill('Retouched portrait');
    await page.getByLabel('Quantity of line 2').fill('12');
    await page.getByLabel('Unit price of line 2').fill('25');
    // From the price list: its name and its price.
    await page.getByLabel('From the price list').selectOption({ label: 'Family session · 240.00' });
    await expect(page.getByLabel('Description of line 3')).toHaveValue('Family session');
    await expect(page.getByLabel('Unit price of line 3')).toHaveValue('240.00');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Everything it must state is there.')).toBeVisible();
    await expect(page.locator('article.doc')).toContainText('Valid until');
    await expect(page.locator('article.doc')).toContainText('€1,190.00');
    await shot(page, testInfo, 'quotes-01-draft');

    const confirm = await openIssue(page, 'Issue quote');
    const quote = (await confirm.getByText(/^A-\d{4}-\d{4}$/).innerText()).trim();
    expect(quote).toMatch(/^A-\d{4}-0001$/);
    await confirm.getByRole('button', { name: 'Approve & issue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Quote ${quote}`);
    // A quote asks for no payment and is never reminded.
    await expect(page.getByRole('button', { name: 'Record a payment' })).toHaveCount(0);
    await shot(page, testInfo, 'quotes-02-issued');

    // Accepted: it becomes a draft invoice with the same lines, numbered in the invoices' series.
    await page.getByRole('button', { name: 'Invoice this quote' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice: draft');
    await expect(page.getByLabel('Description of line 1')).toHaveValue(
      'Team portraits, half a day',
    );
    await expect(page.getByLabel('Quantity of line 2')).toHaveValue('12');
    await page.getByLabel('Date of the service').fill(seeded.sessionDay);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Everything it must state is there.')).toBeVisible();
    const invoiceConfirm = await openIssue(page, 'Issue invoice');
    const invoice = (await invoiceConfirm.getByText(/^\d{4}-\d{4}$/).innerText()).trim();
    expect(invoice).toMatch(/^\d{4}-0001$/);
    await invoiceConfirm.getByRole('button', { name: 'Approve & issue' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Invoice ${invoice}`);
    await expect(page.locator('article.doc')).toContainText('€1,190.00');
    await shot(page, testInfo, 'quotes-03-invoiced');
  });
});
