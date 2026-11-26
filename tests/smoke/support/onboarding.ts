/**
 * Steps the onboarding tests share, done through the screen: open the place
 * where a studio gives the address of its website, and give one.
 *
 * The websites are the invented ones the stack serves (`fixtureSite`). No
 * test reads anybody's real website, and none calls a paid model: the test
 * environment runs the stand-in.
 */
import { expect, type Locator, type Page } from '@playwright/test';

/** The progress feed: what the reader has done so far, line by line. */
export const feed = (page: Page): Locator =>
  page.getByRole('log', { name: 'What has happened so far' });

export async function openImport(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/setup/website`);
  await page.getByRole('link', { name: 'Bring over a website' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Bring over your website' }),
  ).toBeVisible();
}

export async function readWebsite(page: Page, address: string): Promise<void> {
  await page.getByLabel('Address of your website').fill(address);
  await page.getByRole('button', { name: 'Read my website' }).click();
}
