import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { answered, ask, conversation } from './support/assistant.ts';
import { stickingOutOnAPhone } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

/**
 * Phase 14's first line (ADR 0056): in the admin, the assistant answers "how
 * many new enquiries this week?" from read commands, run in the jobs app with
 * the stand-in model. The owner sees the conversation among everyone's.
 */
test.describe('assistant', () => {
  test.describe.configure({ timeout: 180_000 });

  test('answers how many new enquiries came in this week, from what it read', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);

    // Two enquiries that came by telephone this week, typed in by the owner.
    for (const [name, address] of [
      ['Paul Gruber', 'paul.gruber'],
      ['Lena Maier', 'lena.maier'],
    ] as const) {
      await page.goto(`/studio/${studio.slug}/leads`);
      await page.getByRole('button', { name: 'Type in an enquiry' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Name', { exact: true }).fill(name);
      await dialog
        .getByLabel('Email', { exact: true })
        .fill(`${address}.${studio.slug}@example.org`);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    }

    // The assistant is in the sidebar, and asked, it reads the enquiries and counts them.
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Assistant' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Assistant');
    await shot(page, testInfo, 'assistant-01-empty');
    await ask(page, studio.slug, 'How many new enquiries came in this week?');
    await answered(page);
    const said = conversation(page);
    await expect(said.getByText('How many new enquiries came in this week?')).toBeVisible();
    await expect(said.getByText('Looked at the enquiries.')).toBeVisible();
    await expect(said.getByText('You have 2 new enquiries this week.')).toBeVisible();
    await shot(page, testInfo, 'assistant-02-answered');
    expect(await violationsOn(page)).toEqual([]);

    // The conversation is listed as the owner's own, and among everyone's.
    const list = page.getByRole('navigation', { name: 'Conversations' });
    await expect(list.getByRole('link', { name: /How many new enquiries/ })).toBeVisible();
    await list.getByRole('link', { name: 'Everyone’s conversations' }).click();
    await expect(page.getByRole('heading', { name: 'Everyone’s conversations' })).toBeVisible();
    await expect(list.getByRole('link', { name: /How many new enquiries/ })).toBeVisible();
    await shot(page, testInfo, 'assistant-03-everyone');

    // On a phone the conversation fits the screen.
    await list.getByRole('link', { name: /How many new enquiries/ }).click();
    expect(await stickingOutOnAPhone(page)).toBe(0);
  });
});
