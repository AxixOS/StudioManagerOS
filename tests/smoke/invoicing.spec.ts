import { expect, test, type Page } from '@playwright/test';
import { extractText, getDocumentProxy } from 'unpdf';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, openIssue, seedInvoicing } from './support/invoicing.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/** The document as the screen draws it, in words, as a person reads it. */
const previewText = async (page: Page): Promise<string> =>
  (await page.locator('article.doc').innerText()).replace(/\s+/g, ' ');

const issue = async (page: Page, kindButton: string) => {
  const confirm = await openIssue(page, kindButton);
  await expect(confirm).toContainText('can never be changed again');
  const number = (await confirm.getByText(/^\d{4}-\d{4}$|^[AK]-\d{4}-\d{4}$/).innerText()).trim();
  await confirm.getByRole('button', { name: 'Approve & issue' }).click();
  await expect(page.getByText('Issued. Its PDF is being made.')).toBeVisible();
  return number;
};

test.describe('invoicing', () => {
  test.describe.configure({ timeout: 180_000 });

  test('an invoice made from a booking takes the next number, shows the company and the VAT per rate, cannot change, and its PDF says what the screen says', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);

    // From the calendar: the booked session becomes a draft invoice with its line and its date.
    await page.goto(`/studio/${studio.slug}/calendar?week=${seeded.sessionDay}`);
    await page
      .getByRole('listitem')
      .filter({ hasText: `Portrait session: ${FIXTURE.client}` })
      .getByRole('button', { name: 'Invoice it' })
      .click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice: draft');
    await expect(page.getByLabel('Client', { exact: true })).toHaveValue(/[0-9a-f-]{36}/);
    await expect(page.getByLabel('Description of line 1')).toHaveValue('Portrait session');
    await expect(page.getByLabel('Date of the service')).toHaveValue(seeded.sessionDay);
    await page.getByLabel('Language of the document').selectOption('en');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    // The company is the recipient, in bold above the person; it can be switched off and on.
    await expect(page.locator('article.doc strong.doc-party-company')).toHaveText(FIXTURE.company);
    await page.getByLabel('Show the company name on the document').uncheck();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('article.doc')).not.toContainText(FIXTURE.company);
    await page.getByLabel('Show the company name on the document').check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('article.doc strong.doc-party-company')).toHaveText(FIXTURE.company);

    // A second line at the reduced rate: the breakdown shows net and VAT per rate.
    await page.getByRole('button', { name: 'Add a line' }).click();
    await page.getByLabel('Description of line 2').fill('Photo book');
    await page.getByLabel('Unit price of line 2').fill('45');
    await page.getByLabel('VAT rate of line 2').selectOption({ label: '10 %' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // A toast from an earlier save may still be showing: wait for the document itself.
    await expect(page.locator('article.doc')).toContainText('Photo book');
    await expect(page.getByText('Everything it must state is there.')).toBeVisible();
    const draft = await previewText(page);
    for (const fact of [
      'Net 20 %',
      'VAT 20 % €30.00',
      'Net 10 %',
      'VAT 10 % €4.09',
      'Total €225.00',
    ]) {
      expect(draft, fact).toContain(fact);
    }
    await shot(page, testInfo, 'invoicing-01-draft-from-a-booking');

    // Issued: the next number of the series, and from then on nothing on it can change.
    const number = await issue(page, 'Issue invoice');
    expect(number).toMatch(/^\d{4}-0001$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Invoice ${number}`);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Description of line 1')).toHaveCount(0);
    await expect(page.getByText('Issued documents stay as they were issued.')).toBeVisible();
    await shot(page, testInfo, 'invoicing-02-issued');

    // Its PDF, made by the jobs app from the same snapshot, says what the screen says.
    await expect(async () => {
      await page.reload();
      await expect(page.getByRole('link', { name: 'Download PDF' })).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 90_000 });
    const screen = await previewText(page);
    const href = await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href');
    const pdf = await page.request.get(href ?? '');
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect(pdf.headers()['content-disposition']).toBe(`attachment; filename="${number}.pdf"`);
    const read = await extractText(await getDocumentProxy(new Uint8Array(await pdf.body())), {
      mergePages: true,
    });
    const text = read.text.replace(/\s+/g, ' ');
    expect(read.totalPages).toBe(1);
    for (const fact of [
      `Invoice ${number}`,
      FIXTURE.company,
      FIXTURE.client,
      FIXTURE.businessName,
      'Net 20 %',
      'VAT 10 %',
      '€225.00',
      FIXTURE.iban,
    ]) {
      expect(screen, `screen: ${fact}`).toContain(fact);
      expect(text, `pdf: ${fact}`).toContain(fact);
    }
    await shot(page, testInfo, 'invoicing-03-pdf-kept');

    // The next invoice takes the next number.
    await page.goto(`/studio/${studio.slug}/invoices`);
    await page.getByRole('button', { name: 'New invoice' }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    await page.getByLabel('Client', { exact: true }).selectOption({ label: FIXTURE.client });
    await page.getByLabel('Date of the service').fill(seeded.sessionDay);
    await page.getByRole('button', { name: 'Add a line' }).click();
    await page.getByLabel('Description of line 1').fill('Prints');
    await page.getByLabel('Unit price of line 1').fill('60');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Everything it must state is there.')).toBeVisible();
    const next = await issue(page, 'Issue invoice');
    expect(Number(next.slice(5))).toBe(Number(number.slice(5)) + 1);
    await page.goto(`/studio/${studio.slug}/invoices`);
    await expect(page.getByRole('link', { name: number })).toBeVisible();
    await expect(page.getByRole('link', { name: next })).toBeVisible();
    await shot(page, testInfo, 'invoicing-04-the-list');
  });
});
