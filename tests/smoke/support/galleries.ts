/**
 * Galleries and the client portal as people use them (ADRs 0053, 0054): the
 * owner makes a gallery for a client, uploads photographs into it and sends
 * it; a client signs in by the link in their email. Every person is invented.
 */
import { commands } from '@studio/core';
import { connectDatabase } from '@studio/db';
import { expect, type Browser, type APIRequestContext, type Page } from '@playwright/test';
import { waitForEmail } from './mailbox.ts';
import { cameraJpeg } from './photos.ts';
import { asOwner, testDatabase } from './site.ts';

/** A client of the studio with an address, added through the command layer as the owner would. */
export async function seedClient(
  ownerEmail: string,
  slug: string,
  person: { firstName: string; lastName: string; email: string },
): Promise<void> {
  const db = connectDatabase({ url: testDatabase.app, environment: 'test', maxConnections: 2 });
  try {
    const { owner, kernel } = await asOwner(db, ownerEmail, slug);
    const added = await kernel.run(
      commands.client.add,
      {
        ...person,
        phone: null,
        street: null,
        postcode: null,
        city: null,
        country: null,
        companyId: null,
        leadSourceId: null,
        notes: null,
      },
      owner,
    );
    if (added.status !== 'done') throw new Error('The client was not added.');
  } finally {
    await db.close();
  }
}

/** Three photographs drawn for the test, as a camera would write them. */
export async function weddingPhotos(
  count = 3,
): Promise<{ name: string; mimeType: string; buffer: Buffer }[]> {
  const pictures = ['coast-landscape', 'meadow-landscape', 'harbour-landscape'] as const;
  return Promise.all(
    Array.from({ length: count }, async (_, index) => ({
      name: `wedding-${String(index + 1).padStart(3, '0')}.jpg`,
      mimeType: 'image/jpeg',
      buffer: await cameraJpeg(2400, 1600, pictures[index % pictures.length]),
    })),
  );
}

/** Makes a gallery for a client on the galleries page, and opens it. */
export async function makeGallery(
  page: Page,
  slug: string,
  client: string,
  title: string,
): Promise<string> {
  await page.goto(`/studio/${slug}/galleries`);
  await page.getByLabel('Client', { exact: true }).selectOption({ label: client });
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Make the gallery' }).click();
  await expect(page).toHaveURL(/\/galleries\/[0-9a-f-]{36}$/);
  return page.url();
}

/** Uploads photographs into the open gallery and waits until the image job made each one's sizes. */
export async function uploadInto(page: Page, files: { name: string }[]): Promise<void> {
  await page.getByLabel('Choose photographs').setInputFiles(files as never);
  // The browser sends the files from this page: each must be in storage before it is left.
  const uploads = page.getByRole('list', { name: 'Uploads' });
  for (const file of files) {
    await expect(
      uploads.getByRole('listitem').filter({ hasText: file.name }).getByText('Uploaded'),
    ).toBeVisible({ timeout: 60_000 });
  }
  const url = page.url();
  await expect(async () => {
    await page.goto(url);
    for (const file of files) {
      await expect(
        page.getByRole('listitem').filter({ hasText: file.name }).locator('img'),
      ).toBeVisible({ timeout: 1_000 });
    }
  }).toPass({ timeout: 120_000 });
}

/** The owner sends the open gallery, approving the proposal; the facts name everyone it reaches. */
export async function sendGallery(page: Page, to: string[]): Promise<void> {
  const confirm = page.getByRole('alertdialog');
  await expect(async () => {
    await page.getByRole('button', { name: 'Send the gallery' }).click();
    await expect(confirm).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  for (const address of to) await expect(confirm).toContainText(address);
  await confirm.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('The gallery is on its way.')).toBeVisible();
}

/** A client opens the link in their email in a browser of their own and presses "Sign in". */
export async function signInFromEmail(
  browser: Browser,
  request: APIRequestContext,
  to: string,
  subject: string,
): Promise<Page> {
  const mail = await waitForEmail(request, to, subject, 40_000);
  const client = await (await browser.newContext()).newPage();
  await client.goto(mail.link);
  await expect(client.getByRole('heading', { level: 1 })).toContainText('Sign in to');
  await client.getByRole('button', { name: 'Sign in' }).click();
  await expect(client).not.toHaveURL(/\/_portal\/in\//);
  return client;
}
