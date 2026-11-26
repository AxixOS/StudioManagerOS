import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { card, describe, library, openPhotographs, upload } from './support/library.ts';
import { cameraJpeg, factsOf, largePng, WRITTEN_BY_THE_CAMERA } from './support/photos.ts';
import { shot, showLazyPictures } from './support/screens.ts';
import { originalIsStored, originalKeysOf, seedSite, siteUrl, testStore } from './support/site.ts';

const MIB = 1024 * 1024;

/** Every address a file was sent to from the browser. The application must not be one of them. */
function uploadsFrom(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') sent.push(request.url());
  });
  return sent;
}

const select = (page: Page, name: string): Promise<void> =>
  card(page, name)
    .getByRole('checkbox', { name: `Select ${name}` })
    .check();

/** Puts the selected photographs into the one gallery the test site has, as a draft. */
async function addSelectedToGallery(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Add to a gallery' }).click();
  await page
    .getByRole('dialog', { name: 'Add to a gallery' })
    .getByRole('button', { name: 'Add as a draft' })
    .click();
  await expect(library(page).getByRole('status').filter({ hasText: 'new draft' })).toBeVisible();
}

test.describe('media', () => {
  // A journey with uploads and a background job that encodes pictures: it gets more than a minute.
  test.describe.configure({ timeout: 180_000 });

  test('a photograph uploaded in the admin gets its sizes, loses what the camera wrote, and appears in the portfolio at its own shape', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });
    const landscape = await cameraJpeg(2600, 1733, 'ridge-landscape');
    const portrait = await cameraJpeg(1400, 2100, 'birch-portrait');
    const sent = uploadsFrom(page);

    await openPhotographs(page, studio.slug);
    await expect(library(page).getByText('No photographs yet.')).toBeVisible();
    await shot(page, testInfo, 'media-01-empty-library');

    // What is not a photograph is told so in the browser, before a byte is sent.
    await page
      .getByLabel('Choose photographs')
      .setInputFiles([
        { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
      ]);
    await expect(page.getByRole('list', { name: 'Uploads' }).getByRole('alert')).toHaveText(
      'Only JPEG, PNG and WebP photographs can be uploaded.',
    );
    expect(sent).toEqual([]);

    await upload(page, [
      { name: 'ridge.jpg', mimeType: 'image/jpeg', buffer: landscape },
      { name: 'birches.jpg', mimeType: 'image/jpeg', buffer: portrait },
    ]);
    // Each file went from this browser straight to storage, in one piece. None went through the application.
    expect(sent).toHaveLength(2);
    for (const address of sent) expect(address.startsWith(testStore.originalsUrl)).toBe(true);
    await expect(card(page, 'ridge.jpg')).toContainText('2600 × 1733 px');
    await expect(card(page, 'birches.jpg')).toContainText('1400 × 2100 px');
    await shot(page, testInfo, 'media-02-photographs-ready');

    // A photograph needs words before it can go on a page.
    await select(page, 'ridge.jpg');
    await select(page, 'birches.jpg');
    await expect(library(page).getByText('2 photographs selected')).toBeVisible();
    await expect(
      library(page).getByText('Describe every selected photograph first.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to a gallery' })).toBeDisabled();
    await describe(page, 'ridge.jpg', 'A ridge under a low sun');
    await describe(page, 'birches.jpg', 'Birches on a hillside');

    await page.getByRole('button', { name: 'Add to a gallery' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add to a gallery' });
    await expect(dialog.getByLabel('Gallery')).toContainText('Recent work (/work), 3 pictures');
    await shot(page, testInfo, 'media-03-add-to-a-gallery');
    await dialog.getByRole('button', { name: 'Add as a draft' }).click();
    await expect(library(page).getByRole('status').filter({ hasText: 'new draft' })).toContainText(
      '2 photographs are in a new draft of “Work”.',
    );
    await shot(page, testInfo, 'media-04-in-a-draft');

    // Nothing has changed for the public: the page still shows its three drawn pictures.
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const visitor = await desktop.newPage();
    await visitor.goto(siteUrl(site.host, site.work.path));
    const gallery = visitor.locator('[data-block="portfolio"]');
    await expect(gallery.locator('img')).toHaveCount(3);

    // Publishing the draft is the same approved step as for any change to a page.
    await page.getByRole('link', { name: 'Publish it under Pages and look' }).click();
    await page.getByRole('button', { name: 'Publish Work' }).click();
    await page.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('Work is live.')).toBeVisible();

    await visitor.reload();
    await expect(gallery.locator('img')).toHaveCount(5);
    await showLazyPictures(visitor);
    // The page says early which host its photographs come from.
    await expect(visitor.locator('link[rel="preconnect"]')).toHaveAttribute(
      'href',
      new URL(testStore.mediaUrl).origin,
    );
    const uploaded = gallery.locator('picture img');
    await expect(uploaded).toHaveCount(2);
    await expect(uploaded.first()).toHaveAttribute('alt', 'A ridge under a low sun');
    await expect(uploaded.last()).toHaveAttribute('alt', 'Birches on a hillside');

    const shown = await uploaded.evaluateAll((images) =>
      (images as HTMLImageElement[]).map((image) => {
        const box = image.getBoundingClientRect();
        return {
          address: image.currentSrc,
          arrived: image.naturalWidth > 0,
          shape: box.width / box.height,
          standIn: image.style.backgroundImage.startsWith('url("data:image/webp;base64,'),
        };
      }),
    );
    // Each keeps its own shape: a landscape and a portrait, not two equal tiles.
    expect(Math.abs((shown[0]?.shape ?? 0) - 2600 / 1733)).toBeLessThan(0.03);
    expect(Math.abs((shown[1]?.shape ?? 0) - 1400 / 2100)).toBeLessThan(0.03);
    for (const picture of shown) {
      expect(picture.arrived).toBe(true);
      expect(picture.standIn).toBe(true);
      // The modern format, in the smallest size that is sharp in a third of this screen,
      // from the public address, under a name that is 32 random characters and not an id.
      expect(picture.address.startsWith(`${testStore.mediaUrl}/`)).toBe(true);
      expect(picture.address).toMatch(/\/[a-f0-9]{32}\/1\/480\.avif$/);
    }
    await shot(visitor, testInfo, 'media-05-in-the-portfolio');

    // Every size the page offers is there, is what it says it is, may be kept for good,
    // and carries nothing of what the camera wrote into the file.
    const offered = await gallery
      .locator('picture source')
      .evaluateAll((sources) =>
        sources.flatMap((source) =>
          (source.getAttribute('srcset') ?? '').split(', ').map((entry) => entry.split(' ')),
        ),
      );
    // 2600 wide: 480, 960, 1600, 2400. 1400 wide: 480, 960 and its own 1400. Each as AVIF and WebP.
    expect(offered).toHaveLength(14);
    for (const [address = '', width = ''] of offered) {
      const response = await visitor.request.get(address);
      expect(response.status(), address).toBe(200);
      expect(response.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
      const body = await response.body();
      const facts = await factsOf(body);
      expect(`${facts.width}w`, address).toBe(width);
      expect(address.endsWith(`.${facts.format}`), address).toBe(true);
      expect(facts.hasExif, address).toBe(false);
      for (const written of Object.values(WRITTEN_BY_THE_CAMERA)) {
        expect(body.includes(written), `${written} in ${address}`).toBe(false);
      }
    }

    // The page itself says nothing internal: no file name, no id, nothing of where the original lies.
    const html = await visitor.content();
    for (const internal of ['ridge.jpg', 'birches.jpg', site.studioId, 'studios/']) {
      expect(html).not.toContain(internal);
    }
    // And the originals, with everything the camera wrote, cannot be read by anybody.
    const originals = await originalKeysOf(site.studioId);
    expect(originals).toHaveLength(2);
    for (const key of originals) {
      expect((await visitor.request.get(`${testStore.originalsUrl}/${key}`)).status()).toBe(403);
    }
    expect(await violationsOn(visitor)).toEqual([]);

    // On a phone the same page asks for a larger size, because its screen is three times as dense.
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const pocket = await phone.newPage();
    await pocket.goto(siteUrl(site.host, site.work.path));
    await showLazyPictures(pocket);
    const onPhone = await pocket
      .locator('[data-block="portfolio"] picture img')
      .evaluateAll((images) => (images as HTMLImageElement[]).map((image) => image.currentSrc));
    expect(onPhone).toHaveLength(2);
    for (const address of onPhone) expect(address).toMatch(/\/1\/960\.avif$/);
    expect(await violationsOn(pocket)).toEqual([]);
    await shot(pocket, testInfo, 'media-06-portfolio-on-a-phone');

    await desktop.close();
    await phone.close();
  });

  test('a photograph can be taken out and put back, but not while a page shows it', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug, { gallery: true });
    await openPhotographs(page, studio.slug);
    await upload(page, [
      {
        name: 'on-a-page.jpg',
        mimeType: 'image/jpeg',
        buffer: await cameraJpeg(900, 600, 'meadow-landscape'),
      },
      {
        name: 'spare.jpg',
        mimeType: 'image/jpeg',
        buffer: await cameraJpeg(600, 900, 'dusk-portrait'),
      },
    ]);
    await describe(page, 'on-a-page.jpg', 'A meadow in the morning');
    await select(page, 'on-a-page.jpg');
    await addSelectedToGallery(page);

    // A draft of a page shows it now, so it stays, and the refusal says where it is shown.
    await card(page, 'on-a-page.jpg').getByRole('button', { name: 'Remove on-a-page.jpg' }).click();
    await expect(
      page.getByText('on-a-page.jpg is shown on Work (/work). Take it off the page first.'),
    ).toBeVisible();
    await expect(card(page, 'on-a-page.jpg').locator('img')).toBeVisible();

    // A photograph no page shows leaves at once, with an Undo.
    await card(page, 'spare.jpg').getByRole('button', { name: 'Remove spare.jpg' }).click();
    await expect(page.getByText('spare.jpg was removed.')).toBeVisible();
    await expect(card(page, 'spare.jpg').locator('img')).toHaveCount(0);
    await expect(library(page).getByRole('heading', { name: 'Recently removed' })).toBeVisible();
    await shot(page, testInfo, 'media-07-removed-with-undo');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('spare.jpg is back in the library.')).toBeVisible();
    await expect(card(page, 'spare.jpg').locator('img')).toBeVisible();

    // After the Undo has gone, the list of removed photographs still offers the way back.
    await card(page, 'spare.jpg').getByRole('button', { name: 'Remove spare.jpg' }).click();
    await expect(card(page, 'spare.jpg').locator('img')).toHaveCount(0);
    await library(page).getByRole('button', { name: 'Put spare.jpg back' }).click();
    await expect(card(page, 'spare.jpg').locator('img')).toBeVisible();
    await expect(library(page).getByRole('heading', { name: 'Recently removed' })).toHaveCount(0);
  });

  test('a removed photograph says until when it can be put back, and can be erased for good at once', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });
    await openPhotographs(page, studio.slug);
    await upload(page, [
      {
        name: 'to-erase.jpg',
        mimeType: 'image/jpeg',
        buffer: await cameraJpeg(900, 600, 'meadow-landscape'),
      },
    ]);

    // Where its files are while it is in the library: one size the public can fetch,
    // and the untouched original in the private bucket.
    // The browser chooses which size to show once the picture starts to load: wait for that,
    // as a busy machine may not have chosen yet when the picture first shows its stand-in.
    const picture = card(page, 'to-erase.jpg').locator('img');
    const sourceOf = () => picture.evaluate((img: HTMLImageElement) => img.currentSrc);
    await expect.poll(sourceOf, { timeout: 15_000 }).toMatch(new RegExp(`^${testStore.mediaUrl}/`));
    const size = await sourceOf();
    expect((await page.request.get(size)).status()).toBe(200);
    const [original = ''] = await originalKeysOf(site.studioId);
    expect(await originalIsStored(original)).toBe(true);

    await card(page, 'to-erase.jpg').getByRole('button', { name: 'Remove to-erase.jpg' }).click();
    const removed = library(page).getByRole('region', { name: 'Recently removed' });
    // It says until when it can be put back: a day, a week from now. (Which day exactly
    // depends on the studio's time zone, so the test allows a day either side.)
    const until = (await removed.getByText(/^Can be put back until /).textContent()) ?? '';
    expect(until).toMatch(/^Can be put back until \D*\d{1,2}\D+\d{4}$/);
    const days =
      (new Date(until.replace('Can be put back until ', '')).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(5);
    expect(days).toBeLessThan(8);
    await shot(page, testInfo, 'media-09-removed-says-until-when');

    // "Erase now" only asks. The confirmation names the photograph and says it cannot be undone.
    await removed.getByRole('button', { name: 'Erase to-erase.jpg now' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Erase this photograph for good?' });
    await expect(dialog).toContainText('to-erase.jpg');
    await expect(dialog).toContainText('This cannot be undone.');
    await shot(page, testInfo, 'media-10-erase-asks-first');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Nothing was erased.')).toBeVisible();
    expect((await page.request.get(size)).status()).toBe(200);
    expect(await originalIsStored(original)).toBe(true);

    // Approved, it is gone from the list at once, and the job erases its files.
    await removed.getByRole('button', { name: 'Erase to-erase.jpg now' }).click();
    await dialog.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.getByText('to-erase.jpg is being erased for good.')).toBeVisible();
    await expect(library(page).getByRole('heading', { name: 'Recently removed' })).toHaveCount(0);

    // A file erased while it is being sent ends that answer with a reset (the store keeps
    // running): that is "not gone yet", and the next question finds it gone.
    await expect
      .poll(
        async () => {
          try {
            return (await page.request.get(size)).status();
          } catch {
            return 'reset';
          }
        },
        { timeout: 60_000 },
      )
      .toBe(404);
    await expect.poll(() => originalIsStored(original), { timeout: 60_000 }).toBe(false);
    // And the photograph itself is forgotten: nothing of it is left in the database.
    await expect.poll(() => originalKeysOf(site.studioId), { timeout: 60_000 }).toEqual([]);
    await shot(page, testInfo, 'media-11-erased-for-good');
  });

  test('a large photograph goes to storage in parts, straight from the browser', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const large = await largePng(16 * MIB + 1000);
    const { width, height } = await factsOf(large);
    const file = testInfo.outputPath('harbour-panorama.png');
    await writeFile(file, large);
    const sent = uploadsFrom(page);

    await openPhotographs(page, studio.slug);
    await upload(page, [file]);

    // Three parts of at most 8 MiB, each to its own signed address at the store.
    const parts = sent.map((address) => new URL(address).searchParams.get('partNumber'));
    expect([...parts].sort()).toEqual(['1', '2', '3']);
    for (const address of sent) expect(address.startsWith(testStore.originalsUrl)).toBe(true);
    // Storage joined them, and the image job read the whole picture.
    await expect(card(page, 'harbour-panorama.png')).toContainText(
      `${String(width)} × ${String(height)} px`,
    );
    await shot(page, testInfo, 'media-08-a-large-file-arrived');
  });
});
