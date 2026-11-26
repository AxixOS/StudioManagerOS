/**
 * The move from the old system in the suite (ADR 0062): the content pack in the
 * repository, the old site's URL inventory, and the invented old database's
 * blog posts at the addresses the inventory holds the new site to.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { commands } from '@studio/core';
import { inventorySchema, type Inventory } from '@studio/core/migration';
import { connectDatabase } from '@studio/db';
import { createOldSystem, oldSystemRows, runSql, type OldPost } from '@studio/db/local';
import { createStorage } from '@studio/storage';
import { cameraJpeg } from './photos.ts';
import { address, signInByLink, unique } from './flows.ts';
import { shot } from './screens.ts';
import { asOwner, testDatabase } from './site.ts';

const MIGRATION_DIR = fileURLToPath(new URL('../../../migration/', import.meta.url));

/**
 * The pack the suite moves: a studio's own where this repository holds one, the
 * invented example otherwise (the public distribution holds only that one).
 * `MIGRATION_SMOKE_PACK` names another.
 */
export const PACK_DIR = (() => {
  const packs = readdirSync(MIGRATION_DIR).filter((name) =>
    existsSync(join(MIGRATION_DIR, name, 'url-inventory.json')),
  );
  const chosen =
    process.env.MIGRATION_SMOKE_PACK ?? packs.find((name) => name !== 'example') ?? 'example';
  return join(MIGRATION_DIR, chosen);
})();
/** A folder that never exists: the suite never sees the pack's private part, only invented reviews. */
export const NO_PRIVATE_PART = join(tmpdir(), 'studio-smoke-no-private-part');

export const inventory = (): Inventory =>
  inventorySchema.parse(JSON.parse(readFileSync(join(PACK_DIR, 'url-inventory.json'), 'utf8')));

/** The old blog's posts as the inventory knows them: address, heading and how many words. */
export function oldPosts(): OldPost[] {
  return inventory()
    .urls.filter(
      (entry) => entry.disposition === 'must-survive' && /^\/blog\/[^/]+\/?$/.test(entry.path),
    )
    .map((entry) => ({
      slug: entry.path.replace(/^\/blog\//, '').replace(/\/$/, ''),
      title: (entry.h1 ?? entry.title ?? 'Beitrag').slice(0, 80),
      words: entry.words,
    }));
}

/** Words inside the old pages' choice lists, by their inventory address: the check leaves them out. */
export const oldSelectWords = (): Record<string, number> =>
  JSON.parse(readFileSync(join(PACK_DIR, 'selects.json'), 'utf8')) as Record<string, number>;

/** How many pages the pack holds: what the import counts of the old site. */
export const packPageCount = (): number =>
  readdirSync(join(PACK_DIR, 'pages')).filter((file) => file.endsWith('.json')).length;

/** The analytics ID the pack carries: the old site loaded it after consent, and so does the new one. */
export const packAnalyticsId = (): string | null =>
  (JSON.parse(readFileSync(join(PACK_DIR, 'site.json'), 'utf8')) as { analyticsId: string | null })
    .analyticsId;

/**
 * A new owner in a new studio, in German and on Vienna's clock as the old one
 * was, brought over from the invented old system: counted, approved and
 * imported through the screen. Screenshots are taken where `shots` names them.
 */
export async function moveStudio(
  page: Page,
  testInfo: TestInfo,
  shots: { counted?: string; approve?: string; imported?: string } = {},
): Promise<{ slug: string; email: string }> {
  const tag = unique(testInfo);
  const email = address('owner', tag);
  await signInByLink(page, email);
  const slug = `moved-${tag}`;
  await expect(page.getByRole('heading', { name: 'Create your studio' })).toBeVisible();
  await page.getByLabel('Your name').fill('Olive Owner');
  await page.getByLabel('Studio name').fill(`Moved ${tag}`);
  await page.getByLabel('Studio address').fill(slug);
  await page.getByLabel('Language of the studio').selectOption('de');
  await page.getByLabel('Time zone').selectOption('Europe/Vienna');
  await page.getByLabel('Currency').selectOption('EUR');
  await page.getByRole('button', { name: 'Create studio' }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/${slug}$`));

  await page.getByRole('link', { name: 'Move from the Old System' }).click();
  await expect(page.getByRole('heading', { name: 'Move from the old system' })).toBeVisible();
  await page.getByRole('button', { name: 'Count what the old system holds' }).click();
  await expect(page.getByText('Counted. Read the numbers, then import.')).toBeVisible({
    timeout: 60_000,
  });
  if (shots.counted !== undefined) await shot(page, testInfo, shots.counted);
  await page.getByRole('button', { name: 'Import all of it' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText('Import from the old system?')).toBeVisible();
  if (shots.approve !== undefined) await shot(page, testInfo, shots.approve);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  // The page asks again by itself while the jobs app imports.
  await expect(page.getByText('The import is done.')).toBeVisible({ timeout: 5 * 60_000 });
  if (shots.imported !== undefined) await shot(page, testInfo, shots.imported);
  return { slug, email };
}

/** The row of one kind in the import's report: what the old system held, imported, skipped. */
export async function reportRow(
  page: Page,
  kind: string,
): Promise<{ source: number; imported: number; skipped: number }> {
  const cells = await page.locator(`tr[data-kind="${kind}"] td`).allTextContents();
  const [source, imported, skipped] = cells.map((cell) => Number(cell.trim()));
  return {
    source: source ?? Number.NaN,
    imported: imported ?? Number.NaN,
    skipped: skipped ?? Number.NaN,
  };
}

/**
 * The legal facts a site needs before it may load analytics, invented, with the
 * pack's analytics ID: the owner gives them before the cut-over (runbook).
 */
export async function giveLegalProfile(email: string, slug: string): Promise<void> {
  const db = connectDatabase({ url: testDatabase.app, environment: 'test', maxConnections: 2 });
  try {
    const { owner, kernel } = await asOwner(db, email, slug);
    const asked = await kernel.run(
      commands.site.setLegal,
      {
        profile: {
          businessName: 'Erfundenes Studio e.U.',
          representative: 'Olive Owner',
          street: 'Beispielgasse 1',
          postcode: '1010',
          city: 'Wien',
          country: 'Österreich',
          email: 'studio@smoke.example',
          phone: null,
          vatId: null,
          registerNumber: null,
          registerCourt: null,
          gisaNumber: null,
          trade: 'Berufsfotograf',
          tradeAuthority: 'Erfundene Behörde',
          chamber: null,
          editorialLine: 'Fotografie in Wien.',
        },
        analyticsId: packAnalyticsId(),
      },
      owner,
    );
    if (asked.status !== 'proposed') throw new Error('site.set-legal did not ask for approval');
    await kernel.approve(asked.proposal.id, owner);
  } finally {
    await db.close();
  }
}

/** Publishes the moved site from the migration screen, as the owner does at the cut-over. */
export async function publishMovedSite(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/setup/migration`);
  await page.getByRole('button', { name: 'Publish the site' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText('Publish the whole site?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve & publish' }).click();
  await expect(dialog).toBeHidden();
}

/** Where the invented old store's photographs lie, inside the test environment's originals bucket. */
const OLD_FILES_PREFIX = 'old-system/';

/**
 * The invented old system of the test environment: six drawn photographs put
 * in its object store as the old system's files, then its database, which
 * names them by key and size. Answers its address and the copy job's settings.
 */
export async function makeOldSystem(
  superuserUrl: string,
  store: Record<string, string>,
): Promise<{ url: string; env: Record<string, string> }> {
  const pictures = [
    'coast-landscape',
    'birch-portrait',
    'meadow-landscape',
    'tide-portrait',
    'harbour-landscape',
    'dusk-portrait',
  ] as const;
  const photos = await Promise.all(pictures.map((picture) => cameraJpeg(1200, 800, picture)));
  const keys = (oldSystemRows([], { prefix: OLD_FILES_PREFIX }).gallery_images ?? []).map((row) =>
    String(row.url),
  );
  const storage = createStorage({
    endpoint: required(store, 'STORAGE_ENDPOINT'),
    region: 'auto',
    accessKeyId: required(store, 'STORAGE_ACCESS_KEY_ID'),
    secretAccessKey: required(store, 'STORAGE_SECRET_ACCESS_KEY'),
    buckets: {
      originals: required(store, 'STORAGE_BUCKET_ORIGINALS'),
      derivatives: required(store, 'STORAGE_BUCKET_DERIVATIVES'),
    },
    mediaUrl: required(store, 'MEDIA_URL'),
  });
  try {
    await Promise.all(
      keys.map((key, n) =>
        storage.put({
          bucket: 'originals',
          key,
          body: photos[n] ?? Buffer.alloc(0),
          contentType: 'image/jpeg',
        }),
      ),
    );
  } finally {
    storage.close();
  }
  const url = await createOldSystem(superuserUrl, {
    posts: oldPosts(),
    photos: { prefix: OLD_FILES_PREFIX, bytes: photos.map((photo) => photo.length) },
  });
  return {
    url,
    env: {
      MIGRATION_FILES_ENDPOINT: required(store, 'STORAGE_ENDPOINT'),
      MIGRATION_FILES_BUCKET: required(store, 'STORAGE_BUCKET_ORIGINALS'),
      MIGRATION_FILES_KEY_ID: required(store, 'STORAGE_ACCESS_KEY_ID'),
      MIGRATION_FILES_SECRET: required(store, 'STORAGE_SECRET_ACCESS_KEY'),
    },
  };
}

function required(env: Record<string, string>, name: string): string {
  const value = env[name];
  if (value === undefined) throw new Error(`The local store did not say its ${name}.`);
  return value;
}

/** How many of a studio's gallery photographs are ready: copied from the old store, and sized. */
export async function readyGalleryPhotos(slug: string): Promise<number> {
  const rows = await runSql<{ ready: number }>(
    testDatabase.superuser,
    `select count(*)::int as ready from assets a join studios s on s.id = a.studio_id
      where s.slug = $1 and a.purpose = 'gallery' and a.status = 'ready'`,
    [slug],
  );
  return rows[0]?.ready ?? 0;
}

/** The old addresses the pack leads on, one "from to" pair per line, as the owner pastes them. */
export const packRedirects = (): string => readFileSync(join(PACK_DIR, 'redirects.txt'), 'utf8');
