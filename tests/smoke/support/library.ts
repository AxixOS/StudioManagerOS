/**
 * The photograph library as a person uses it in the admin: open it, upload,
 * and say in words what a photograph shows. Shared by the tests that need a
 * photograph of the studio on a page.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export const library = (page: Page): Locator => page.getByRole('region', { name: 'Library' });
export const card = (page: Page, name: string): Locator =>
  library(page).getByRole('listitem').filter({ hasText: name });

export async function openPhotographs(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/setup/website`);
  await page.getByRole('link', { name: 'Photographs' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Photographs' })).toBeVisible();
}

export type Chosen = { name: string; mimeType: string; buffer: Buffer } | string;
const nameOf = (file: Chosen): string =>
  typeof file === 'string' ? (file.split(/[\\/]/).at(-1) ?? file) : file.name;

/** Chooses files and waits until the image job has made each one's sizes: its picture is in the library. */
export async function upload(page: Page, files: Chosen[]): Promise<void> {
  await page.getByLabel('Choose photographs').setInputFiles(files as never);
  for (const file of files) {
    await expect(card(page, nameOf(file)).locator('img')).toBeVisible({ timeout: 120_000 });
  }
}

/** Says in words what a photograph shows, and waits until the library has it. */
export async function describe(page: Page, name: string, words: string): Promise<void> {
  const field = card(page, name).getByLabel(`What ${name} shows`);
  await field.fill(words);
  await field.press('Enter');
  await expect(card(page, name).getByLabel(`What ${name} shows`)).toHaveValue(words);
  await expect(card(page, name).getByRole('button', { name: 'Save' })).toBeDisabled();
}
