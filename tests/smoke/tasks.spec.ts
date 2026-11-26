import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { seedClient } from './support/galleries.ts';
import { shot } from './support/screens.ts';

/**
 * Tasks (ADR 0059): one is added for a person, by a day, about a client; it
 * stands on the client's page; it is finished and opened again.
 */
test.describe('tasks', () => {
  test('a task is added for a client, shows on the client’s page, and is finished and opened again', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedClient(email, studio.slug, {
      firstName: 'Lea',
      lastName: 'Brunner',
      email: `lea.brunner.${studio.slug}@example.org`,
    });

    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Tasks' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tasks');
    await page.getByLabel('Task').fill('Order the backdrop');
    await page.getByLabel('Due').fill('2026-12-01');
    await page.getByLabel('Client').selectOption({ label: 'Lea Brunner' });
    await page.getByRole('button', { name: 'Add' }).click();
    const open = page.getByRole('heading', { name: 'Open' }).locator('..');
    await expect(open.getByText('Order the backdrop')).toBeVisible();
    await expect(open.getByRole('link', { name: 'Lea Brunner' })).toBeVisible();
    await shot(page, testInfo, 'tasks-01-open');
    expect(await violationsOn(page)).toEqual([]);

    // It stands on her page.
    await open.getByRole('link', { name: 'Lea Brunner' }).click();
    const tasks = page.getByRole('heading', { name: 'Tasks' }).locator('..');
    await expect(tasks.getByText('Order the backdrop')).toBeVisible();
    await shot(page, testInfo, 'tasks-02-client');

    // Finished, and opened again.
    await page.goBack();
    await page.getByRole('button', { name: 'Mark “Order the backdrop” done' }).click();
    const finished = page.getByRole('heading', { name: 'Finished' }).locator('..');
    await expect(finished.getByText('Order the backdrop')).toBeVisible();
    await expect(page.getByText('Nothing to do.')).toBeVisible();
    await shot(page, testInfo, 'tasks-03-done');
    await page.getByRole('button', { name: 'Open “Order the backdrop” again' }).click();
    await expect(open.getByText('Order the backdrop')).toBeVisible();
  });
});
