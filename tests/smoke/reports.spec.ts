import { expect, test, type Page } from '@playwright/test';
import { formatMoney } from '@studio/core/money';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { BOOKED, DOCS, LEADS, MONTH, PAID, seedOctober } from './support/reports.ts';
import { shot } from './support/screens.ts';

/**
 * The reports (ADR 0060): on an invented October, every figure the page
 * shows equals the one computed here, from the plain facts the month was
 * made of and nothing the app says.
 */
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
const inside = (day: string, from: string, to: string) => day >= from && day <= to;

function expected(from: string, to: string) {
  const invoices = DOCS.filter((d) => d.kind === 'invoice');
  const note = DOCS[2];
  const owed = invoices.map((invoice, index) =>
    invoice.day > to
      ? 0
      : Math.max(
          0,
          invoice.gross -
            total(
              PAID.filter((p) => p.invoice === index && !p.reversed && p.day <= to).map(
                (p) => p.amount,
              ),
            ) -
            (index === 1 && note.day <= to ? note.gross : 0),
        ),
  );
  const leads = LEADS.filter((lead) => inside(lead.day, from, to));
  const converted = leads.filter((lead) => lead.converted).length;
  return {
    invoiced: total(
      DOCS.filter((d) => inside(d.day, from, to)).map((d) =>
        d.kind === 'credit_note' ? -d.net : d.net,
      ),
    ),
    received: total(
      PAID.filter((p) => !p.reversed && inside(p.day, from, to)).map((p) => p.amount),
    ),
    open: total(owed),
    enquiries: leads.length,
    conversion: leads.length === 0 ? null : converted / leads.length,
    bookings: BOOKED.filter((b) => !b.cancelled && inside(b.day, from, to)).length,
  };
}

const figure = (page: Page, key: string) => page.locator(`[data-figure="${key}"] dd`).first();
const euros = (minor: number) => formatMoney(minor, 'EUR', 'en', { cents: 'always' });
const percent = (share: number | null) =>
  share === null
    ? 'None yet'
    : new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 }).format(share);

test.describe('reports', () => {
  test('every figure of a month equals the one computed from what happened in it', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedOctober(email, studio.slug);

    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports');
    await page.getByLabel('From', { exact: true }).fill(MONTH.from);
    await page.getByLabel('To', { exact: true }).fill(MONTH.to);
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page).toHaveURL(/from=2026-10-01&to=2026-10-31/);

    for (const [from, to, step] of [
      [MONTH.from, MONTH.to, 'reports-01-month'],
      ['2026-10-01', '2026-10-15', 'reports-02-first-half'],
    ] as const) {
      await page.goto(`/studio/${studio.slug}/reports?from=${from}&to=${to}`);
      const want = expected(from, to);
      await expect(figure(page, 'invoiced')).toHaveText(euros(want.invoiced));
      await expect(figure(page, 'received')).toHaveText(euros(want.received));
      await expect(figure(page, 'open')).toHaveText(euros(want.open));
      await expect(figure(page, 'enquiries')).toHaveText(String(want.enquiries));
      await expect(figure(page, 'conversion')).toHaveText(percent(want.conversion));
      await expect(figure(page, 'bookings')).toHaveText(String(want.bookings));
      await shot(page, testInfo, step);
    }
    expect(await violationsOn(page)).toEqual([]);

    // The sources of the month's enquiries, and who paid the most.
    await page.goto(`/studio/${studio.slug}/reports?from=${MONTH.from}&to=${MONTH.to}`);
    const sources = page.getByRole('table');
    const fair = LEADS.filter((lead) => lead.fair);
    const converted = fair.filter((lead) => lead.converted).length;
    await expect(sources.getByRole('row', { name: /Wedding fair/ }).getByRole('cell')).toHaveText([
      'Wedding fair',
      String(fair.length),
      String(converted),
      percent(converted / fair.length),
    ]);
    const best = page
      .getByRole('heading', { name: 'Top clients' })
      .locator('..')
      .getByRole('listitem');
    await expect(best.first()).toContainText('Mara Lind');
    await expect(best.first()).toContainText(euros(36_000));
    await expect(best.nth(1)).toContainText('Tom Weber');
    await expect(best.nth(1)).toContainText(euros(8_000));
    await shot(page, testInfo, 'reports-03-sources');
  });
});
