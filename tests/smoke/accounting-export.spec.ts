import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { DOCS, MONTH, seedOctober } from './support/reports.ts';
import { shot } from './support/screens.ts';

/**
 * The accounting export (ADR 0060): the month's documents as BMD postings
 * and as a plain CSV, each read back as its format says, its sums those of
 * the documents the month was made of.
 */
const BMD_HEAD =
  'satzart;konto;gkonto;belegnr;belegdatum;buchsymbol;buchcode;prozent;steuercode;betrag;steuer;text';
const CSV_HEAD = 'kind,number,issue_date,client,company,currency,net,tax,gross,paid,open';
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
const signed = (kind: string, minor: number) => (kind === 'credit_note' ? -minor : minor);

test.describe('accounting export', () => {
  test('a month is downloaded as BMD postings and as CSV that add up to its documents', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedOctober(email, studio.slug);

    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Accounting Export' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accounting export');
    await page.getByLabel('From', { exact: true }).fill(MONTH.from);
    await page.getByLabel('To', { exact: true }).fill(MONTH.to);
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(/from=2026-10-01&to=2026-10-31/);
    await expect(page.getByText('Have your accountant confirm them')).toBeVisible();
    await shot(page, testInfo, 'accounting-export-01-page');
    expect(await violationsOn(page)).toEqual([]);

    // BMD: semicolons, a decimal comma, DD.MM.YYYY, one row per document and rate.
    const bmdLink = page.getByRole('link', { name: 'Download BMD postings' });
    const bmd = await page.request.get((await bmdLink.getAttribute('href')) ?? '');
    expect(bmd.ok()).toBe(true);
    expect(bmd.headers()['content-disposition']).toContain('bmd-2026-10-01_2026-10-31.csv');
    const [head, ...rows] = (await bmd.text()).trimEnd().split('\r\n');
    expect(head).toBe(BMD_HEAD);
    const postings = rows.map((row) => row.split(';'));
    for (const posting of postings) {
      expect(posting).toHaveLength(12);
      expect(posting[0]).toBe('0');
      expect(posting[4]).toMatch(/^\d{2}\.10\.2026$/);
      expect(posting[9]).toMatch(/^-?\d+,\d{2}$/);
      expect(posting[10]).toMatch(/^-?\d+,\d{2}$/);
    }
    // Two invoices (one at two rates) and a credit note.
    expect(postings).toHaveLength(4);
    const cents = (field: string | undefined) =>
      Math.round(Number((field ?? '').replace(',', '.')) * 100);
    expect(total(postings.map((p) => cents(p[9])))).toBe(
      total(DOCS.map((d) => signed(d.kind, d.gross))),
    );
    expect(total(postings.map((p) => cents(p[10])))).toBe(
      total(DOCS.map((d) => signed(d.kind, d.tax))),
    );

    // The plain table: one row per document, with what is paid and open at the end.
    const csvLink = page.getByRole('link', { name: 'Download as CSV' });
    const csv = await page.request.get((await csvLink.getAttribute('href')) ?? '');
    const [csvHead, ...lines] = (await csv.text()).trimEnd().split('\r\n');
    expect(csvHead).toBe(CSV_HEAD);
    const documents = lines.map((line) => line.split(','));
    expect(documents.map((d) => [d[0], d[3], d[8]])).toEqual(
      DOCS.map((d) => [d.kind, d.client, (signed(d.kind, d.gross) / 100).toFixed(2)]),
    );
    expect(documents.map((d) => d[9])).toEqual(['360.00', '80.00', '0.00']);
    expect(documents.map((d) => d[10])).toEqual(['0.00', '30.00', '0.00']);
  });
});
