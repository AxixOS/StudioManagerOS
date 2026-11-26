/**
 * The page editor as a person uses it: wait until what was typed is saved, find
 * a section, add one, publish. Shared by the tests that write a page.
 */
import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';

/** The words next to the page's name that say what became of the typing. */
export const status = (page: Page): Locator => page.locator('[data-status]');

/** Waits until everything that was typed is saved. */
export const saved = (page: Page): Promise<void> =>
  expect(status(page)).toHaveAttribute('data-status', 'saved', { timeout: 30_000 });

/** One section of the page in the editor, by the kind it is called by: `/^Opening/`. */
export const section = (page: Page, kind: RegExp): Locator =>
  page.getByRole('region', { name: kind });

/** The page as the one renderer draws it, next to the form. */
export const preview = (page: Page): FrameLocator => page.frameLocator('iframe[title="Preview"]');

/**
 * Shows the page on a phone's screen and answers how far it sticks out beyond
 * it, in pixels. An admin screen never should: what is wide (a table) scrolls
 * inside its own frame, and a row of tabs or buttons goes onto a second line.
 *
 * It is measured twice: as it is, and with every letter set a little apart.
 * How wide a row of words is depends on the machine's fonts and on the
 * language. A row of tabs that just fitted with the fonts of Windows was 25
 * pixels too wide with those of the Linux machine the pipeline runs on, and
 * German words are longer than English ones. Wider letters find such a row on
 * any machine. The size the test ran at is put back afterwards.
 */
export async function stickingOutOnAPhone(page: Page): Promise<number> {
  const desk = page.viewportSize();
  const beyond = (): Promise<number> =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  await page.setViewportSize({ width: 390, height: 844 });
  let wider: Awaited<ReturnType<Page['addStyleTag']>> | undefined;
  try {
    await expect
      .poll(() => page.evaluate(() => document.documentElement.clientWidth))
      .toBeLessThanOrEqual(390);
    const asItIs = await beyond();
    wider = await page.addStyleTag({ content: '* { letter-spacing: 0.08em !important; }' });
    return Math.max(asItIs, await beyond());
  } finally {
    await wider?.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });
    if (desk !== null) await page.setViewportSize(desk);
  }
}

/** Adds a section of a kind (`hero`, `rich-text`, `faq`, …). It opens, ready to be filled in. */
export async function addSection(page: Page, kind: string): Promise<void> {
  await page.getByLabel('Add a section').selectOption(kind);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
}

/** Opens the editor of a page from the list of pages. */
export async function editPage(page: Page, slug: string, title: string): Promise<void> {
  await page.goto(`/studio/${slug}/setup/website`);
  await page.getByRole('link', { name: `Edit ${title}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await saved(page);
}

/**
 * Adds a page through the "New page" dialog and lands in its editor. Answers
 * the address the dialog suggested from the name.
 */
export async function newPage(
  page: Page,
  slug: string,
  kind: 'page' | 'landing' | 'post',
  name: string,
): Promise<string> {
  await page.goto(`/studio/${slug}/setup/website`);
  await page.getByRole('button', { name: 'New page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a page' });
  await dialog.getByLabel('What it is').selectOption(kind);
  await dialog.getByLabel('Name of the page').fill(name);
  const address = await dialog.getByLabel('Address').inputValue();
  await dialog.getByRole('button', { name: 'Add and write it' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await saved(page);
  return address;
}

/** Publishes from the editor the way an owner does: ask, read what would go live, approve. */
export async function publishFromEditor(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Publish …' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish this page?' })
    .getByRole('button', { name: 'Approve & publish' })
    .click();
  await expect(page.getByText(/ is live\.$/)).toBeVisible();
}

/**
 * What a visitor's browser is answered when it asks for an address: the status
 * of the very first answer, how often it was sent on, and where it ended.
 */
export async function askFor(
  visitor: Page,
  url: string,
): Promise<{ first: number; hops: number; ended: string; status: number }> {
  const response = await visitor.goto(url);
  if (response === null) throw new Error(`No answer for ${url}.`);
  let request = response.request();
  let hops = 0;
  for (let before = request.redirectedFrom(); before !== null; before = request.redirectedFrom()) {
    request = before;
    hops += 1;
  }
  const first = await request.response();
  return {
    first: first?.status() ?? response.status(),
    hops,
    ended: visitor.url(),
    status: response.status(),
  };
}
