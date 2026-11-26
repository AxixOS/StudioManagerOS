/**
 * A studio moves from the old system (ADR 0062): the owner counts what the
 * invented old database and the content pack hold, approves the import of
 * exactly that, and reads what came over. Every kind is accounted for, and
 * with the invented data every row comes over: the counts match the source.
 *
 * Then the footer the old site carried, now the studio's own: the owner
 * changes it in one language, approves it, and the public page shows it.
 */
import { expect, test } from '@playwright/test';
import { IMPORT_KINDS, OLD_TABLES, type ImportKind } from '@studio/core/migration';
import { oldSystemRows } from '@studio/db/local';
import {
  moveStudio,
  oldPosts,
  packPageCount,
  publishMovedSite,
  readyGalleryPhotos,
  reportRow,
} from './support/migration.ts';
import { shot } from './support/screens.ts';
import { hostOf, siteUrl } from './support/site.ts';

/** What the source holds of each kind: the invented rows, and the pack's pages and footer. */
function expected(): Record<ImportKind, number> {
  const rows = oldSystemRows(oldPosts());
  return Object.fromEntries(
    IMPORT_KINDS.map((kind) => [
      kind,
      kind === 'pages'
        ? packPageCount()
        : kind === 'site'
          ? 1
          : (rows[OLD_TABLES[kind].table]?.length ?? 0),
    ]),
  ) as Record<ImportKind, number>;
}

test('a studio moves from the old system: counted, approved, imported, accounted for', async ({
  page,
}, testInfo) => {
  test.setTimeout(10 * 60_000);
  const { slug } = await moveStudio(page, testInfo, {
    counted: 'migration-import-01-counted',
    approve: 'migration-import-02-approve',
    imported: 'migration-import-03-imported',
  });

  // Every kind: what the old system held came over, row for row, and nothing was skipped.
  for (const [kind, count] of Object.entries(expected())) {
    expect(await reportRow(page, kind), kind).toEqual({
      source: count,
      imported: count,
      skipped: 0,
    });
  }
  await expect(page.getByText('Not every row is accounted for.')).toHaveCount(0);

  // The clients are the studio's now, in its admin.
  await page.getByRole('link', { name: 'Clients', exact: true }).click();
  await expect(page.getByRole('link', { name: /Anna Beispiel/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hugo Beispiel/ })).toBeVisible();
  await shot(page, testInfo, 'migration-import-04-clients');

  // The old photographs follow from the old store, read back and compared, then sized as any upload.
  await expect.poll(() => readyGalleryPhotos(slug), { timeout: 3 * 60_000 }).toBe(6);
  await page.getByRole('link', { name: 'Galleries', exact: true }).click();
  await page.getByRole('link', { name: /Galerie 1/ }).click();
  await expect(page.locator('main img').first()).toBeVisible();
  await shot(page, testInfo, 'migration-import-05-photographs');

  // The old site's footer is the studio's to change: in its second language where it has one,
  // approved, and on the page.
  await page.goto(`/studio/${slug}/setup/website/footer`);
  const language =
    (await page.getByRole('textbox', { name: 'Footer in English' }).count()) > 0
      ? 'English'
      : 'German';
  await page.getByRole('textbox', { name: `Footer in ${language}` }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Open by appointment, also on Saturdays.');
  await page.getByRole('button', { name: `Save the ${language} footer` }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText(`Change the ${language} footer?`)).toBeVisible();
  await shot(page, testInfo, 'migration-import-06-footer');
  await dialog.getByRole('button', { name: 'Change the footer' }).click();
  await expect(page.getByText('The footer is changed.')).toBeVisible();

  await publishMovedSite(page, slug);
  await page.goto(siteUrl(hostOf(slug), language === 'English' ? '/en' : '/'));
  await expect(page.locator('footer')).toContainText('Open by appointment, also on Saturdays.');
  await page.locator('footer').scrollIntoViewIfNeeded();
  await shot(page, testInfo, 'migration-import-07-footer-on-the-site');
});
