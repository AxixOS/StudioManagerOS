import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { seedClient } from './support/galleries.ts';
import { shot } from './support/screens.ts';

/**
 * A studio's data and a client's (ADR 0060): the owner approves writing out
 * everything, the job writes the file, and the owner downloads it; a client's
 * data is downloaded for their request, and the client is erased by an
 * approved proposal, leaving their invoices to the law.
 */
const SECRET = /token|hash|secret|seal|password|cipher|_key$|^key$|stripe/i;

test.describe('data export', () => {
  test('the owner downloads all of the studio’s data, then a client’s, and erases the client', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const clientEmail = `nora.falk.${studio.slug}@example.org`;
    await seedClient(email, studio.slug, {
      firstName: 'Nora',
      lastName: 'Falk',
      email: clientEmail,
    });

    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Studio Data' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Studio data');
    await expect(page.getByText('Nothing written out yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Write out all data' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm.getByText('7')).toBeVisible();
    await shot(page, testInfo, 'data-export-01-confirm');
    await confirm.getByRole('button', { name: 'Write it out' }).click();
    await expect(confirm).toBeHidden();

    // The job writes the file; the page shows it once it is there.
    const download = page.getByRole('link', { name: /^Download \(/ });
    await expect(async () => {
      await page.reload();
      await expect(download).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByText(/Downloadable until/)).toBeVisible();
    await shot(page, testInfo, 'data-export-02-ready');
    expect(await violationsOn(page)).toEqual([]);

    const file = await page.request.get((await download.getAttribute('href')) ?? '');
    expect(file.ok()).toBe(true);
    const written = (await file.json()) as {
      format: string;
      tables: Record<string, Record<string, unknown>[]>;
    };
    expect(written.format).toBe('studio-export/1');
    expect(written.tables.clients?.map((row) => row.email)).toEqual([clientEmail]);
    for (const [table, rows] of Object.entries(written.tables)) {
      for (const row of rows) {
        for (const column of Object.keys(row)) {
          expect(SECRET.test(column), `${table}.${column}`).toBe(false);
        }
      }
    }

    // The client's own data, for their request.
    await page.goto(`/studio/${studio.slug}/clients`);
    await page.getByRole('link', { name: 'Nora Falk' }).click();
    const theirs = page.getByRole('link', { name: 'Download their data' });
    const read = await page.request.get((await theirs.getAttribute('href')) ?? '');
    expect(read.ok()).toBe(true);
    const data = (await read.json()) as { client: { email: string }[] };
    expect(data.client.map((row) => row.email)).toEqual([clientEmail]);
    await shot(page, testInfo, 'data-export-03-client');

    // Their erasure: named in the preview, done only once it is approved.
    await page.getByRole('button', { name: 'Erase this client' }).click();
    const erase = page.getByRole('alertdialog');
    await expect(erase.getByText('Nora Falk')).toBeVisible();
    await expect(erase.getByText(clientEmail)).toBeVisible();
    await shot(page, testInfo, 'data-export-04-erase');
    await erase.getByRole('button', { name: 'Erase', exact: true }).click();
    await expect(erase).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erased client');
    await expect(page.getByText(clientEmail)).toHaveCount(0);
    await expect(page.getByText(/^Erased on their request on /)).toBeVisible();
    // Nobody fills an erased client in again, or erases them twice.
    await expect(page.getByRole('button', { name: 'Erase this client' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Change' })).toHaveCount(0);
    await shot(page, testInfo, 'data-export-05-erased');
  });
});
