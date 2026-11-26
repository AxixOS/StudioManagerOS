import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { seedClient, signInFromEmail } from './support/galleries.ts';
import { countAfterWaiting } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * Questionnaires (ADR 0058): the studio writes typed questions and sends them
 * by approval; the client answers in the portal, is told what is missing with
 * everything typed kept, and answers once; the studio reads the answers under
 * the questions as they were sent, whatever it edits afterwards.
 */
test.describe('questionnaires', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a questionnaire is sent, answered once in the portal, and read under the questions as sent', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug);
    const client = `nina.berger.${studio.slug}@example.org`;
    await seedClient(email, studio.slug, { firstName: 'Nina', lastName: 'Berger', email: client });

    // Three questions of three kinds.
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Questionnaires' }).click();
    await page.getByRole('link', { name: 'New questionnaire' }).click();
    await page.getByLabel('Title').fill('Before your portrait');
    await page.getByRole('button', { name: 'Add a question' }).click();
    await page.getByLabel('Question 1').fill('Who is coming?');
    await page.getByLabel('An answer is required').check();
    await page.getByRole('button', { name: 'Add a question' }).click();
    await page.getByLabel('Question 2').fill('Where would you like it?');
    await page.getByLabel('Kind of answer').nth(1).selectOption('choice');
    await page.getByLabel('Choices').fill('In the studio\nOutdoors');
    await page.getByRole('button', { name: 'Add a question' }).click();
    await page.getByLabel('Question 3').fill('Bringing a pet?');
    await page.getByLabel('Kind of answer').nth(2).selectOption('yes-no');
    await page.getByRole('button', { name: 'Save the questionnaire' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Before your portrait');
    await shot(page, testInfo, 'questionnaires-01-editor');
    expect(await violationsOn(page)).toEqual([]);

    // Sending is a proposal the owner approves.
    await page
      .getByLabel('Client', { exact: true })
      .selectOption({ label: `Nina Berger (${client})` });
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText(client);
    await expect(confirm).toContainText('3');
    await shot(page, testInfo, 'questionnaires-02-send');
    expect(await countAfterWaiting(page.request, client)).toBe(0);
    await confirm.getByRole('button', { name: 'Send it' }).click();
    await expect(page.getByRole('link', { name: 'Nina Berger' })).toBeVisible();

    // Nina answers: what is missing is said, and what she chose stays chosen.
    const portal = await signInFromEmail(browser, page.request, client, 'A few questions');
    await expect(portal.getByRole('heading', { level: 1 })).toHaveText('Before your portrait');
    await portal.getByLabel('Outdoors').check();
    await portal.getByRole('button', { name: 'Send the answers' }).click();
    await expect(
      portal.getByRole('alert').filter({ hasText: 'Some answers need another look' }),
    ).toBeVisible();
    await expect(portal.getByText('This question needs an answer.')).toBeVisible();
    await expect(portal.getByLabel('Outdoors')).toBeChecked();
    await shot(portal, testInfo, 'questionnaires-03-missing');
    expect(await violationsOn(portal)).toEqual([]);
    await portal.getByLabel(/Who is coming\?/).fill('Nina and her dog');
    await portal.getByLabel('Yes').check();
    await portal.getByRole('button', { name: 'Send the answers' }).click();
    await expect(portal.getByText('Answered. Thank you.')).toBeVisible();
    await expect(portal.getByText('Nina and her dog')).toBeVisible();
    await expect(portal.getByRole('button', { name: 'Send the answers' })).toHaveCount(0);
    await shot(portal, testInfo, 'questionnaires-04-answered');

    // The studio renames a question afterwards: the answers stay under the question as it was asked.
    await page.reload();
    await page.getByLabel('Question 1').fill('Who comes along?');
    await page.getByRole('button', { name: 'Save the questionnaire' }).click();
    await expect(page.getByText('Questionnaire saved.')).toBeVisible();
    await page.getByRole('link', { name: 'Nina Berger' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Answers');
    const answers = page.locator('dl');
    await expect(answers).toContainText('Who is coming?');
    await expect(answers).not.toContainText('Who comes along?');
    await expect(answers).toContainText('Nina and her dog');
    await expect(answers).toContainText('Outdoors');
    await expect(answers).toContainText('Yes');
    await shot(page, testInfo, 'questionnaires-05-answers');
  });
});
