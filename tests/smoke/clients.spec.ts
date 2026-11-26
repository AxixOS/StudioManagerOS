import { expect, test, type Page } from '@playwright/test';
import { stickingOutOnAPhone } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

/** Fills the client dialog that is open on `page` and saves it. */
async function fillClient(page: Page, fields: Record<string, string>): Promise<void> {
  const dialog = page.getByRole('dialog');
  for (const [label, value] of Object.entries(fields)) {
    const field = dialog.getByLabel(label, { exact: true });
    if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
      await field.selectOption({ label: value });
    } else {
      await field.fill(value);
    }
  }
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('clients', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a client is added by hand, belongs to a company, is found, changed, removed and put back', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const base = `/studio/${studio.slug}/clients`;

    // A company first, with its VAT number.
    await page.goto(`${base}/companies`);
    await page.getByRole('button', { name: 'Add a company' }).click();
    await page.getByRole('dialog').getByLabel('Name of the company').fill('Atelier Licht OG');
    await page.getByRole('dialog').getByLabel('VAT number (optional)').fill('ATU12345678');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Atelier Licht OG');
    await expect(page.getByText('VAT number: ATU12345678')).toBeVisible();

    // A client without a name is given back, with what was typed.
    await page.goto(base);
    await expect(page.getByText('No clients yet.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Add a client' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Email (optional)').fill('sophie.bauer@example.org');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText('Please give it a name.')).toBeVisible();
    await expect(dialog.getByLabel('Email (optional)')).toHaveValue('sophie.bauer@example.org');
    await shot(page, testInfo, 'clients-01-a-name-is-needed');
    await fillClient(page, {
      'First name': 'Sophie',
      'Last name': 'Bauer',
      'Telephone (optional)': '+43 676 5554443',
      'Town (optional)': 'Linz',
      Company: 'Atelier Licht OG',
      'Notes (optional)': 'Prefers mornings.',
    });
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sophie Bauer');
    await expect(page.getByRole('link', { name: 'Atelier Licht OG' })).toBeVisible();
    await expect(page.getByText('Prefers mornings.')).toBeVisible();
    await shot(page, testInfo, 'clients-02-a-client');

    // Found by any part of what the studio knows.
    await page.goto(base);
    await page.getByRole('searchbox', { name: 'Find a client' }).fill('linz');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.getByRole('link', { name: /Sophie Bauer/ })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Find a client' }).fill('nobody here');
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.getByText('No client matches “nobody here”.')).toBeVisible();
    await page.getByRole('link', { name: 'Show all' }).click();
    await page.getByRole('link', { name: /Sophie Bauer/ }).click();

    // Changed: the status says she is not a client at the moment. The page has just been
    // opened from a link; a press before it is ready does nothing, so again until the dialog is up.
    await expect(async () => {
      await page.getByRole('button', { name: 'Change' }).click();
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await fillClient(page, { 'Last name': 'Bauer-Lang', Status: 'Inactive' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sophie Bauer-Lang');
    await expect(page.getByText('Inactive', { exact: true })).toBeVisible();

    // Removed, with an Undo that puts her back.
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page).toHaveURL(new RegExp(`${base}$`));
    await expect(page.getByText('Sophie Bauer-Lang was removed.')).toBeVisible();
    await shot(page, testInfo, 'clients-03-removed-with-undo');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sophie Bauer-Lang');

    // The company counts her, and nothing on these screens runs off a phone.
    await page.goto(`${base}/companies`);
    await expect(page.getByRole('link', { name: /Atelier Licht OG/ })).toContainText('1 person');
    for (const path of [base, `${base}/companies`]) {
      await page.goto(path);
      expect(await stickingOutOnAPhone(page)).toBe(0);
    }
  });
});
