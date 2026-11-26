import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

/** A list as a German spreadsheet saves it: `;` between fields, a mark at the start, a quoted field. */
const LIST = [
  `${String.fromCharCode(0xfeff)}Vorname;Nachname;E-Mail;Telefon;Ort;Firma`,
  'Eva;Huber;eva.huber@example.org;;Wien;"Huber; Partner GmbH"',
  'Paul;Gruber;;+43 664 1112223;Linz;',
  'P.;Gruber;;0664 1112223;Linz;',
  ';;nobody@example.org;;;',
].join('\r\n');

test.describe('client import', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a CSV file is read in the browser, checked first, imported without duplicates, and taken back', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const base = `/studio/${studio.slug}/clients`;
    await page.goto(base);
    await page.getByRole('link', { name: 'Import a list' }).click();
    await page.getByLabel('CSV file').setInputFiles({
      name: 'kunden.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(LIST, 'utf8'),
    });

    // The columns are matched by their German headings; one can be changed.
    await expect(page.getByLabel('Column “Vorname”')).toHaveValue('firstName');
    await expect(page.getByLabel('Column “Firma”')).toHaveValue('company');
    await page.getByLabel('Column “Ort”').selectOption({ label: 'Leave out' });
    await page.getByLabel('Column “Ort”').selectOption({ label: 'Town' });
    await page.getByRole('button', { name: 'Check' }).click();

    // What would happen, before anything is written.
    const counts = page.getByRole('status').filter({ hasText: 'to add' });
    await expect(counts).toHaveText(
      '2 clients to add, 1 already known, 1 row that cannot be read.',
    );
    await expect(page.getByText('The same person as a row above')).toBeVisible();
    await expect(page.getByText('No name')).toBeVisible();
    await shot(page, testInfo, 'client-import-01-checked');
    await page.goto(base);
    await expect(page.getByText('No clients yet.', { exact: false })).toBeVisible();

    // Imported for real: two people, one company, nobody twice.
    await page.goto(`${base}/import`);
    await page.getByLabel('CSV file').setInputFiles({
      name: 'kunden.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(LIST, 'utf8'),
    });
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(counts).toBeVisible();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${base}$`));
    await expect(page.getByText('2 clients were added.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Eva Huber/ })).toContainText(
      'Huber; Partner GmbH',
    );
    await expect(page.getByRole('link', { name: /Gruber/ })).toHaveCount(1);
    await shot(page, testInfo, 'client-import-02-imported');

    // Taken back as a whole, from the toast.
    await page.getByRole('button', { name: 'Undo the import' }).click();
    await expect(page.getByText('The import was taken back: 2 clients removed.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Eva Huber|Gruber/ })).toHaveCount(0);
    await shot(page, testInfo, 'client-import-03-taken-back');
  });
});
