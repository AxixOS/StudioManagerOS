import { expect, test, type Locator, type Page } from '@playwright/test';
import { editPage, newPage, preview, saved } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * AI writing beside the page (ADR 0061), against the stand-in model: a draft is
 * written by the jobs app from the studio's live pages, shown as plain text,
 * applied by adding blocks, and taken out again with Undo. What the studio
 * wrote stays as it was throughout.
 */

/** The sections of the page in the editor, by name, in order. */
const sections = (page: Page): Promise<string[]> =>
  page.locator('section[aria-labelledby$="-name"]').evaluateAll((all) =>
    all.map((element) => {
      const id = element.getAttribute('aria-labelledby') ?? '';
      return document.getElementById(id)?.textContent.trim() ?? '';
    }),
  );

const writingPanel = (page: Page): Locator => page.locator('[aria-labelledby="writing-heading"]');

/** Asks for a draft and waits until the jobs app has written it. */
async function writeDraft(page: Page, brief: string): Promise<Locator> {
  const panel = writingPanel(page);
  await panel.getByLabel('What should it be about?').fill(brief);
  await panel.getByRole('button', { name: 'Write a draft' }).click();
  const draft = panel.getByRole('article').filter({ hasText: `Asked for: ${brief}` });
  await expect(draft).toHaveAttribute('data-draft', 'ready', { timeout: 60_000 });
  return draft;
}

test.describe('writing', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a section is written beside the page, added to it, and taken out again', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug);
    await editPage(page, studio.slug, 'Home');
    const before = await sections(page);
    const studioHeading = preview(page).getByRole('heading', {
      name: 'Photographs that feel like you',
    });
    await expect(studioHeading).toBeVisible();

    const draft = await writeDraft(page, 'A section about what to bring to a session');
    // A draft is plain text beside the page: the page itself has not changed.
    await expect(draft.locator('[data-written]')).toContainText('What to bring to a session');
    expect(await sections(page)).toEqual(before);
    await draft.scrollIntoViewIfNeeded();
    await shot(page, testInfo, 'writing-01-draft-beside-the-page');

    await draft.getByRole('button', { name: 'Apply to the page' }).click();
    await expect(page.getByText('The draft was added to the page.')).toBeVisible();
    await saved(page);
    const added = await sections(page);
    // Only added: every section the studio had is there, in its place, and one more at the end.
    expect(added.slice(0, before.length)).toEqual(before);
    expect(added).toHaveLength(before.length + 1);
    await expect(
      preview(page).getByRole('heading', { name: 'What to bring to a session' }),
    ).toBeVisible();
    await expect(studioHeading).toBeVisible();
    await shot(page, testInfo, 'writing-02-added-to-the-page');

    // Undo works after a reload too: the draft remembers what it added.
    await page.reload();
    await saved(page);
    const again = writingPanel(page)
      .getByRole('article')
      .filter({ hasText: 'Asked for: A section about what to bring to a session' });
    await again.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('What the draft added was taken out again.')).toBeVisible();
    await saved(page);
    expect(await sections(page)).toEqual(before);
    await expect(
      preview(page).getByRole('heading', { name: 'What to bring to a session' }),
    ).toHaveCount(0);
    await expect(studioHeading).toBeVisible();
    await expect(again.getByRole('button', { name: 'Apply to the page' })).toBeVisible();
    await shot(page, testInfo, 'writing-03-taken-out-again');
  });

  test('a blog post fills only what is empty, and its cost is shown against the allowance', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug);
    await newPage(page, studio.slug, 'post', 'Before your session');
    const title = page.getByLabel('Name of the page');
    const description = page.getByLabel('Description in search results (optional)');
    await expect(description).toHaveValue('');

    const draft = await writeDraft(page, 'Preparing for a family session by the water');
    await draft.getByRole('button', { name: 'Apply to the page' }).click();
    await saved(page);
    // The name the studio gave the post stays; the empty description is filled.
    await expect(title).toHaveValue('Before your session');
    await expect(description).not.toHaveValue('');
    await shot(page, testInfo, 'writing-04-post-filled-where-empty');

    await page.goto(`/studio/${studio.slug}/setup/ai`);
    await expect(page.getByRole('heading', { level: 1, name: 'AI use' })).toBeVisible();
    const row = page.locator('tr[data-purpose="writing.blog-post"]');
    await expect(row).toContainText('Monthly allowance');
    await expect(row.locator('td').nth(2)).toHaveText('1');
    await shot(page, testInfo, 'writing-05-ai-use');
  });
});
