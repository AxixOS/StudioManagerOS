import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

const list = (page: Page): Locator => page.getByRole('region', { name: 'What you offer' });
const row = (page: Page, service: string): Locator =>
  list(page).getByRole('row', { name: new RegExp(service) });

/** Opens the form for a new service and fills in what is given. A price is typed as a person types it. */
async function add(
  page: Page,
  service: { name: string; description?: string; price?: ['fixed' | 'from', string] },
): Promise<Locator> {
  await page.getByRole('button', { name: 'Add a service' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a service' });
  await dialog.getByLabel('Name').fill(service.name);
  if (service.description !== undefined) {
    await dialog.getByLabel('Description').fill(service.description);
  }
  if (service.price !== undefined) {
    await dialog.getByLabel('Price', { exact: true }).selectOption(service.price[0]);
    await dialog.getByLabel('Amount in EUR').fill(service.price[1]);
  }
  await dialog.getByRole('button', { name: 'Save' }).click();
  return dialog;
}

test.describe('services', () => {
  test('a studio keeps its list of services: a price is typed the way people write money, and a service can go and come back', async ({
    page,
  }, testInfo) => {
    await signUpWithStudio(page, testInfo);
    await page.getByRole('link', { name: 'Services & Prices' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Services & prices' })).toBeVisible();
    await expect(list(page).getByText('Nothing is on the list yet.')).toBeVisible();
    await shot(page, testInfo, 'services-01-empty-list');

    // What cannot be read as one amount is given back, and everything typed stays in the form.
    const form = await add(page, {
      name: 'Family session',
      description: 'One hour in the studio or outdoors.',
      price: ['fixed', '290 or so'],
    });
    await expect(form).toContainText('This cannot be read as one amount.');
    await expect(form.getByLabel('Name')).toHaveValue('Family session');
    await expect(form.getByLabel('Amount in EUR')).toHaveValue('290 or so');
    // Nothing was saved. (Asked by its words: behind an open dialog, the page has no roles to ask by.)
    await expect(page.getByText('Nothing is on the list yet.')).toBeVisible();
    await shot(page, testInfo, 'services-02-amount-not-read');

    // Written the German way, with a dot for the thousands and a comma for the cents.
    await form.getByLabel('Amount in EUR').fill('1.290,50');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Family session is saved.')).toBeVisible();
    await expect(row(page, 'Family session')).toContainText('€1,290.50');
    await expect(row(page, 'Family session')).toContainText('One hour in the studio or outdoors.');

    await add(page, { name: 'Newborn session', price: ['from', '340'] });
    await expect(row(page, 'Newborn session')).toContainText('from €340');
    // A service may be on the list without a price. Then the list says so in words, and shows no number.
    await add(page, { name: 'Business portrait' });
    await expect(row(page, 'Business portrait')).toContainText('No price stated');
    await shot(page, testInfo, 'services-03-list');

    // Changing a price: the field shows what was saved, to the cent.
    await page.getByRole('button', { name: 'Edit Family session' }).click();
    const change = page.getByRole('dialog', { name: 'Change this service' });
    await expect(change.getByLabel('Amount in EUR')).toHaveValue('1290.50');
    await change.getByLabel('Amount in EUR').fill('290');
    await change.getByRole('button', { name: 'Save' }).click();
    await expect(row(page, 'Family session')).toContainText('€290');
    await expect(row(page, 'Family session')).not.toContainText('1,290');

    // Removing offers Undo, and Undo puts the service back.
    await page.getByRole('button', { name: 'Remove Business portrait' }).click();
    await expect(page.getByText('Business portrait was taken off the list.')).toBeVisible();
    await expect(row(page, 'Business portrait')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Business portrait is back on the list.')).toBeVisible();
    await expect(row(page, 'Business portrait')).toContainText('No price stated');

    // Without Undo, what was removed is kept below the list and can be put back from there.
    await page.getByRole('button', { name: 'Remove Newborn session' }).click();
    await expect(row(page, 'Newborn session')).toHaveCount(0);
    const removed = page.getByRole('region', { name: 'Taken off the list' });
    await expect(removed.getByRole('listitem')).toContainText(['Newborn session']);
    await shot(page, testInfo, 'services-04-taken-off-the-list');
    await removed.getByRole('button', { name: 'Put Newborn session back' }).click();
    await expect(row(page, 'Newborn session')).toContainText('from €340');
    await expect(removed).toHaveCount(0);
  });
});
