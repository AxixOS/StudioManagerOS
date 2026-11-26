import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import {
  makeGallery,
  seedClient,
  sendGallery,
  signInFromEmail,
  uploadInto,
  weddingPhotos,
} from './support/galleries.ts';
import { waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/**
 * Phase 12's acceptance test (ADR 0054): the studio uploads a gallery and
 * approves "send"; the client signs in by the link in the email and sees only
 * their own; they favourite photographs and send a selection, and the studio
 * is told; they download a photograph and the ZIP of them all.
 */
test.describe('galleries', () => {
  test.describe.configure({ timeout: 300_000 });

  test('a gallery is sent, seen only by its client, picked from, and downloaded', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const anna = `anna.${studio.slug}@example.org`;
    const ben = `ben.${studio.slug}@example.org`;
    const other = `oskar.${studio.slug}@example.org`;
    await seedClient(email, studio.slug, { firstName: 'Anna', lastName: 'Example', email: anna });
    await seedClient(email, studio.slug, { firstName: 'Oskar', lastName: 'Other', email: other });

    // Somebody else's gallery, sent to them first.
    await makeGallery(page, studio.slug, `Oskar Other (${other})`, 'Oskar, portraits');
    await uploadInto(page, await weddingPhotos(1));
    await sendGallery(page, [other]);
    const oskar = await signInFromEmail(browser, page.request, other, 'Your photographs from');
    const oskarsGallery = oskar.url();

    // The studio's gallery for Anna, with a guest.
    await makeGallery(page, studio.slug, `Anna Example (${anna})`, 'Anna and Ben, wedding');
    await uploadInto(page, await weddingPhotos(3));
    await page.getByLabel('A guest’s email address').fill(ben);
    await page.getByRole('button', { name: 'Add the guest' }).click();
    await expect(page.getByText('The guest is added.')).toBeVisible();
    await shot(page, testInfo, 'galleries-01-uploaded');
    await sendGallery(page, [anna, ben]);
    await shot(page, testInfo, 'galleries-02-sent');

    // Anna signs in by the link in her email and lands on her gallery.
    const mail = await waitForEmail(page.request, anna, 'Your photographs from', 40_000);
    await page.goto(mail.viewUrl);
    await shot(page, testInfo, 'galleries-03-email');
    const client = await signInFromEmail(browser, page.request, anna, 'Your photographs from');
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Anna and Ben, wedding');
    await expect(client.getByRole('img', { name: /^Photograph \d of 3$/ })).toHaveCount(3);
    await shot(client, testInfo, 'galleries-04-gallery');
    expect(await violationsOn(client)).toEqual([]);

    // She sees only her own: her front page lists one gallery, and Oskar's is not there for her.
    await client.goto(siteUrl(site.host, '/_portal'));
    await expect(client.getByRole('link', { name: 'Anna and Ben, wedding' })).toBeVisible();
    await expect(client.getByText('Oskar, portraits')).toHaveCount(0);
    await client.goto(oskarsGallery);
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('This gallery is not here.');
    await client.goBack();
    await client.getByRole('link', { name: 'Anna and Ben, wedding' }).click();

    // Two favourites, four stars for one, and the selection goes to the studio.
    await client
      .getByRole('button', { name: /Favourite/ })
      .nth(0)
      .click();
    await expect(client.getByRole('status').filter({ hasText: '1 favourite' })).toBeVisible();
    await client
      .getByRole('button', { name: /Favourite/ })
      .nth(2)
      .click();
    await expect(client.getByRole('status').filter({ hasText: '2 favourites' })).toBeVisible();
    await client.getByRole('link', { name: 'Photograph 2 of 3' }).click();
    await client.getByRole('button', { name: '4 stars' }).click();
    await expect(client.getByRole('button', { name: '4 stars' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await shot(client, testInfo, 'galleries-05-photo');
    expect(await violationsOn(client)).toEqual([]);
    await client.getByRole('link', { name: 'Back to the gallery' }).click();
    await client.getByRole('button', { name: 'Send the selection to' + ` ${studio.name}` }).click();
    await expect(client.getByText('A selection of 2 photographs was sent')).toBeVisible();
    await shot(client, testInfo, 'galleries-06-selection-sent');
    const notice = await waitForEmail(
      page.request,
      email,
      '2 photographs chosen from Anna and Ben, wedding',
      40_000,
    );
    expect(notice.text).toContain(anna);

    // She downloads one photograph as it was uploaded, and then the ZIP of all three.
    await client.getByRole('link', { name: 'Photograph 1 of 3' }).click();
    const one = client.waitForEvent('download');
    await client.getByRole('link', { name: 'Download' }).click();
    expect((await one).suggestedFilename()).toBe('wedding-001.jpg');
    await client.getByRole('link', { name: 'Back to the gallery' }).click();
    await client.getByRole('button', { name: 'Download all' }).click();
    await expect(client.getByRole('link', { name: 'Download the ZIP' })).toBeVisible({
      timeout: 60_000,
    });
    await expect(client.getByRole('status')).toContainText('The ZIP of 3 photographs is ready');
    await shot(client, testInfo, 'galleries-07-zip');
    expect(await violationsOn(client)).toEqual([]);
    const all = client.waitForEvent('download');
    await client.getByRole('link', { name: 'Download the ZIP' }).click();
    const zip = await readFile(await (await all).path());
    expect(zip.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    expect(zip.includes(Buffer.from('wedding-003.jpg'))).toBe(true);

    // The studio sees who picked what.
    await page.goto(`/studio/${studio.slug}/galleries`);
    await page.getByRole('link', { name: 'Anna and Ben, wedding' }).click();
    await expect(page.getByText(/sent a selection of 2 on/)).toBeVisible();
    await expect(page.getByText('wedding-001.jpg, wedding-003.jpg')).toBeVisible();
    await shot(page, testInfo, 'galleries-08-picked');
  });
});
