import { expect, test, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

async function addClient(page: Page, slug: string, fields: Record<string, string>): Promise<void> {
  await page.goto(`/studio/${slug}/clients`);
  await page.getByRole('button', { name: 'Add a client' }).click();
  const dialog = page.getByRole('dialog');
  for (const [label, value] of Object.entries(fields)) {
    await dialog.getByLabel(label, { exact: true }).fill(value);
  }
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
}

test.describe('client merge', () => {
  test.describe.configure({ timeout: 120_000 });

  test('one person typed in twice is found, merged without losing a fact, and the merge is undone', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const base = `/studio/${studio.slug}/clients`;
    await addClient(page, studio.slug, {
      'First name': 'Kathi',
      'Last name': 'Wimmer',
      'Email (optional)': 'kathi.wimmer@gmail.com',
      'Street and number (optional)': 'Hauptplatz 1',
      'Town (optional)': 'Graz',
    });
    // The same person a year later, her address written another way, with her number.
    await addClient(page, studio.slug, {
      'First name': 'Katharina',
      'Last name': 'Wimmer',
      'Email (optional)': 'KathiWimmer+fotos@googlemail.com',
      'Telephone (optional)': '+43 660 7654321',
      'Town (optional)': 'Graz',
    });

    await page.goto(`${base}/duplicates`);
    await expect(
      page.getByText('The same email address · The same name in the same town'),
    ).toBeVisible();
    await expect(page.getByText('96 out of 100')).toBeVisible();
    await shot(page, testInfo, 'client-merge-01-found');

    // Both are as complete, so the older one is kept and the other is merged into it.
    await page.getByRole('button', { name: 'Katharina Wimmer: Merge into Kathi Wimmer' }).click();
    await expect(page.getByText('Katharina Wimmer was merged into Kathi Wimmer.')).toBeVisible();
    await expect(page.getByText('No duplicates found.')).toBeVisible();
    await shot(page, testInfo, 'client-merge-02-merged');

    // Kathi kept everything she had and took the number she lacked.
    await page.goto(base);
    await expect(page.getByRole('link', { name: /Wimmer/ })).toHaveCount(1);
    await page.getByRole('link', { name: /Kathi Wimmer/ }).click();
    await expect(page.getByRole('link', { name: 'kathi.wimmer@gmail.com' })).toBeVisible();
    await expect(page.getByRole('link', { name: '+43 660 7654321' })).toBeVisible();
    await shot(page, testInfo, 'client-merge-03-one-client');

    // The merge is undone from her page: both are clients of their own again.
    await page.getByRole('button', { name: 'Undo the merge with Katharina Wimmer' }).click();
    await expect(page.getByText('Katharina Wimmer is a client of their own again.')).toBeVisible();
    await expect(page.getByRole('link', { name: '+43 660 7654321' })).toHaveCount(0);
    await page.goto(base);
    await expect(page.getByRole('link', { name: /Wimmer/ })).toHaveCount(2);
    await shot(page, testInfo, 'client-merge-04-undone');
  });
});
