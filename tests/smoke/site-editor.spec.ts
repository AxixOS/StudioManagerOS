import { expect, test, type Page, type Route } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import {
  addSection,
  editPage,
  preview,
  saved,
  section,
  status,
  stickingOutOnAPhone,
} from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { describe, openPhotographs, upload } from './support/library.ts';
import { cameraJpeg } from './support/photos.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl, type SeededSite } from './support/site.ts';

/** A new owner with a small site, in the editor of one of its pages. */
async function openEditor(
  page: Page,
  testInfo: Parameters<typeof signUpWithStudio>[1],
  title: 'Home' | 'Prices' | 'Work' = 'Home',
): Promise<{ slug: string; site: SeededSite }> {
  const { email, studio } = await signUpWithStudio(page, testInfo);
  const site = await seedSite(email, studio.slug, { gallery: true });
  await editPage(page, studio.slug, title);
  return { slug: studio.slug, site };
}

/**
 * Holds back what the editor sends to the server, as a slow connection would,
 * until the test lets it go. Everything the editor sends is a POST to its own
 * address.
 */
async function holdSaves(page: Page): Promise<{
  onTheirWay: () => number;
  sent: () => number;
  release: () => Promise<void>;
}> {
  const waiting: Route[] = [];
  let holding = true;
  let sent = 0;
  await page.route('**/setup/website/pages/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    sent += 1;
    if (holding) {
      waiting.push(route);
      return undefined;
    }
    return route.continue();
  });
  return {
    onTheirWay: () => waiting.length,
    sent: () => sent,
    async release() {
      holding = false;
      for (const route of waiting.splice(0)) await route.continue();
    },
  };
}

test.describe('site editor', () => {
  test.describe.configure({ timeout: 120_000 });

  test('what is typed while a save is on its way is neither lost nor replaced', async ({
    page,
  }, testInfo) => {
    await openEditor(page, testInfo);
    const name = page.getByLabel('Name of the page');
    await shot(page, testInfo, 'site-editor-01-opened');

    const saves = await holdSaves(page);
    await name.fill('Home, typed first');
    // The save has left and is on its way. The old editor went wrong exactly here.
    await expect.poll(saves.onTheirWay, { timeout: 15_000 }).toBe(1);
    await expect(status(page)).toHaveAttribute('data-status', 'saving');
    await name.pressSequentially(' and typed while it saved');
    await shot(page, testInfo, 'site-editor-02-typing-while-a-save-is-on-its-way');

    await saves.release();
    // The first save came back: nothing on screen was replaced by what the server had.
    await expect(name).toHaveValue('Home, typed first and typed while it saved');
    await saved(page);
    await expect(name).toHaveValue('Home, typed first and typed while it saved');
    // One save held the first words, a second one the rest. Neither was skipped.
    expect(saves.sent()).toBe(2);
    await shot(page, testInfo, 'site-editor-03-both-saved');

    // What the server holds is everything that was typed.
    await page.reload();
    await expect(name).toHaveValue('Home, typed first and typed while it saved');
    await expect(status(page)).toHaveAttribute('data-status', 'saved');
  });

  test('a page is written, looked at and published from the editor, and nothing unfinished gets out', async ({
    page,
    browser,
  }, testInfo) => {
    const { site } = await openEditor(page, testInfo);

    // The opening is folded like every section of a longer page. Unfolded, its heading is changed.
    const opening = section(page, /^Opening/);
    await page.getByRole('button', { name: /^Opening/ }).click();
    await opening.getByLabel('Heading', { exact: true }).fill('Portraits by the harbour');
    await saved(page);
    await expect(preview(page).getByRole('heading', { level: 1 })).toHaveText(
      'Portraits by the harbour',
      { timeout: 30_000 },
    );
    await shot(page, testInfo, 'site-editor-04-preview-follows-the-typing');

    // A link in the preview is a link, to a keyboard too. Following it leaves the preview where it is.
    const link = preview(page).getByRole('link', { name: 'See prices' }).first();
    await link.focus();
    await link.press('Enter');
    await link.click();
    await expect(preview(page).getByRole('heading', { level: 1 })).toHaveText(
      'Portraits by the harbour',
    );

    // Formatted text: a word set bold from the toolbar, without the cursor leaving the text.
    await addSection(page, 'rich-text');
    const text = section(page, /^Text/);
    await text.getByRole('textbox', { name: 'Text' }).click();
    await page.keyboard.type('We photograph by the water, ');
    await text.getByRole('button', { name: 'Bold' }).click();
    await page.keyboard.type('slowly');
    await text.getByRole('button', { name: 'Bold' }).click();
    await page.keyboard.type(' and in any weather.');
    await saved(page);
    await expect(preview(page).locator('strong')).toHaveText('slowly', { timeout: 30_000 });

    // A section that is not finished: asking to publish names what is missing and does nothing.
    await addSection(page, 'faq');
    await page.getByRole('button', { name: 'Publish …' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: '2 things are still missing' }),
    ).toBeVisible();
    // The page already has one such section. The new one is the last.
    const questions = section(page, /^Questions and answers/).last();
    await expect(questions.getByText('This is still missing.')).toBeVisible();
    await expect(questions.getByText('At least one more is needed here.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await shot(page, testInfo, 'site-editor-05-what-is-missing-is-named');

    // The public site still shows what was live before.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host));
    await expect(visitor.getByRole('heading', { level: 1 })).not.toHaveText(
      'Portraits by the harbour',
    );

    await questions.getByLabel('Heading', { exact: true }).fill('Good to know');
    await questions.getByRole('button', { name: 'Add to “Questions”' }).click();
    await questions.getByLabel('Question', { exact: true }).fill('What if it rains?');
    await questions.getByRole('textbox', { name: 'Answer' }).click();
    await page.keyboard.type('Then we wait for the light after it.');
    await saved(page);
    await expect(page.getByRole('alert').filter({ hasText: 'still missing' })).toHaveCount(0);

    // Publishing asks, with exactly what would go live. Only the approval changes the site.
    await page.getByRole('button', { name: 'Publish …' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Publish this page?' });
    await expect(confirm).toContainText(/Versions*2/);
    await expect(confirm).toContainText('version 1, which is live now');
    await shot(page, testInfo, 'site-editor-06-publishing-asks');
    await visitor.reload();
    await expect(visitor.getByRole('heading', { level: 1 })).not.toHaveText(
      'Portraits by the harbour',
    );

    await confirm.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('Home is live.')).toBeVisible();

    await visitor.reload();
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Portraits by the harbour');
    await expect(visitor.locator('strong').filter({ hasText: 'slowly' })).toBeVisible();
    await expect(visitor.getByText('What if it rains?')).toBeVisible();
    await shot(visitor, testInfo, 'site-editor-07-live');

    // The history holds what was kept, and says which version the public sees.
    await page.getByRole('button', { name: 'Versions' }).click();
    const history = page.getByRole('dialog', { name: 'Versions of this page' });
    await expect(history.getByRole('listitem')).toHaveCount(2);
    await expect(history.getByRole('listitem').first()).toContainText('Version 2');
    await expect(history.getByRole('listitem').first()).toContainText('Live');
    await expect(history.getByRole('listitem').first()).toContainText('by you');
    await shot(page, testInfo, 'site-editor-08-versions');

    // An older version comes back into the editor as a change, and is not published by that.
    await history.getByRole('button', { name: 'Put version 1 back into the editor' }).click();
    await expect(page.getByText('Version 1 is back in the editor.')).toBeVisible();
    await saved(page);
    await expect(section(page, /^Questions and answers/)).toHaveCount(1);
    await visitor.reload();
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Portraits by the harbour');
    await visitor.context().close();
  });

  test('two windows on one page: the second save is refused, and a person decides which side stays', async ({
    page,
  }, testInfo) => {
    await openEditor(page, testInfo);
    const other = await page.context().newPage();
    await other.goto(page.url());
    await saved(other);

    await page.getByLabel('Name of the page').fill('Home, from the first window');
    await saved(page);

    // The second window still shows the page as it was. Its save must not bury the first one's.
    await other.getByLabel('Name of the page').fill('Home, from the second window');
    const conflict = other.getByRole('dialog', { name: 'This page was changed somewhere else' });
    await expect(conflict).toBeVisible({ timeout: 30_000 });
    await expect(other.getByLabel('Name of the page')).toHaveValue('Home, from the second window');
    await shot(other, testInfo, 'site-editor-09-changed-somewhere-else');

    await conflict.getByRole('button', { name: 'Take the other one' }).click();
    await expect(other.getByLabel('Name of the page')).toHaveValue('Home, from the first window');
    await saved(other);

    // The other way round: the first window is behind now, and keeps what it has.
    await other.getByLabel('Name of the page').fill('Home, second window again');
    await saved(other);
    await page.getByLabel('Name of the page').fill('Home, the first window insists');
    const again = page.getByRole('dialog', { name: 'This page was changed somewhere else' });
    await expect(again).toBeVisible({ timeout: 30_000 });
    await again.getByRole('button', { name: 'Keep what I have here' }).click();
    await saved(page);
    await page.reload();
    await expect(page.getByLabel('Name of the page')).toHaveValue('Home, the first window insists');
    await other.close();
  });

  test('a photograph of the library is chosen for a page with the words the library has for it', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    await openPhotographs(page, studio.slug);
    await upload(page, [
      { name: 'quay.jpg', mimeType: 'image/jpeg', buffer: await cameraJpeg(1800, 1200) },
    ]);
    await describe(page, 'quay.jpg', 'The quay at first light');

    await page.goto(`/studio/${studio.slug}/setup/website`);
    await page.getByRole('link', { name: 'Edit Home' }).click();
    await saved(page);
    await page.getByRole('button', { name: /^Opening/ }).click();
    const opening = section(page, /^Opening/);
    await opening.getByRole('button', { name: 'Choose another' }).click();

    const picker = page.getByRole('dialog', { name: 'Choose from your photographs' });
    await expect(picker.getByRole('button', { name: 'The quay at first light' })).toBeVisible();
    await shot(page, testInfo, 'site-editor-10-choosing-a-photograph');
    await picker.getByRole('button', { name: 'The quay at first light' }).click();
    await expect(picker).toBeHidden();
    await expect(opening.getByLabel('What the picture shows')).toHaveValue(
      'The quay at first light',
    );
    await saved(page);
    await expect(preview(page).getByRole('img', { name: 'The quay at first light' })).toBeVisible({
      timeout: 30_000,
    });

    // The editor itself can be used with a keyboard and a screen reader.
    expect(await violationsOn(page)).toEqual([]);
    // And on a phone's screen, with a section open: nothing scrolls sideways.
    expect(await stickingOutOnAPhone(page)).toBe(0);

    await page.getByRole('button', { name: 'Publish …' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish this page?' })
      .getByRole('button', { name: 'Approve & publish' })
      .click();
    await expect(page.getByText('Home is live.')).toBeVisible();

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host));
    await expect(visitor.getByRole('img', { name: 'The quay at first light' })).toBeVisible();
    await shot(visitor, testInfo, 'site-editor-11-the-photograph-is-live');
    await visitor.context().close();
  });
});
