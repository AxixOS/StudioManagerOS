import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { likeAPerson } from './support/assistant.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/**
 * Automations (ADR 0059): the owner writes a rule, and an enquiry on the site
 * adds its task, through the same command a person uses, once. A rule for
 * another trigger adds nothing.
 */
test.describe('automations', () => {
  test.describe.configure({ timeout: 180_000 });

  test('an enquiry on the site adds the task its automation names, and only that one', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { contact: true });

    await page.goto(`/studio/${studio.slug}/tasks`);
    await page.getByRole('link', { name: 'Automations' }).click();
    const rule = async (name: string, trigger: string, title: string) => {
      await page.getByLabel('Name').fill(name);
      await page.getByLabel('When').selectOption(trigger);
      await page.getByLabel('Task to add').fill(title);
      await page.getByLabel('Due in days').fill('1');
      await page.getByRole('button', { name: 'Save the automation' }).click();
      await expect(page.getByText(name)).toBeVisible();
    };
    await rule('Call new enquiries', 'enquiry-received', 'Call back');
    await rule('Prepare bookings', 'booking-confirmed', 'Prepare the set');
    await shot(page, testInfo, 'automations-01-rules');
    expect(await violationsOn(page)).toEqual([]);

    // A visitor writes in through the contact form.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host, site.contact.path));
    const loadedAt = Date.now();
    const form = visitor.locator('[data-block="form"]');
    await form.getByLabel('Name').fill('Ines Wagner');
    await form.getByLabel('Email').fill(`ines.wagner.${studio.slug}@example.org`);
    await form.getByLabel('Message').fill('A family portrait in spring?');
    await likeAPerson(visitor, loadedAt);
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(visitor.getByRole('status')).toHaveText(site.contact.thanks);

    // Its task arrives, added by the automation; the booking's rule added nothing.
    await page.goto(`/studio/${studio.slug}/tasks`);
    await expect
      .poll(
        async () => {
          await page.reload();
          return page.getByText('Call back').count();
        },
        { timeout: 60_000, intervals: [1000] },
      )
      .toBe(1);
    await expect(page.getByText('added by an automation')).toBeVisible();
    await expect(page.getByText('Prepare the set')).toHaveCount(0);
    await shot(page, testInfo, 'automations-02-task');
  });
});
