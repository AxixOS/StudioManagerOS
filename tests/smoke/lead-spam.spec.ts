import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { emailsTo } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

test.describe('lead spam', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a bot that fills the hidden field or forges the stamp sees thanks, and nothing is created', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { contact: true });
    const bot = await (await browser.newContext()).newPage();

    // A script fills every field, the one no person sees among them.
    await bot.goto(siteUrl(site.host, site.contact.path));
    const form = bot.locator('[data-block="form"]');
    await form.getByLabel('Name').fill('Fqpex');
    await form.getByLabel('Email').fill('vfranco@spam.example');
    await form.getByLabel('Message').fill('Cheap followers at www.spam.example');
    await form.locator('input[name="website"]').evaluate((input: HTMLInputElement) => {
      input.value = 'https://spam.example';
    });
    await bot.waitForTimeout(3_000);
    await form.getByRole('button', { name: 'Send' }).click();
    // The same thank-you a person sees: a bot learns nothing.
    await expect(bot.getByRole('status')).toHaveText(site.contact.thanks);
    await shot(bot, testInfo, 'lead-spam-01-a-bot-sees-thanks');

    // A script that leaves the hidden field alone but makes up the moment the form was drawn,
    // to look as if somebody had taken their time.
    await bot.goto(siteUrl(site.host, site.contact.path));
    await form.getByLabel('Name').fill('Xuqcbx');
    await form.getByLabel('Email').fill('lindsay-john@spam.example');
    await form.getByLabel('Message').fill('Hello');
    await form.locator('input[name="form-stamp"]').evaluate((input: HTMLInputElement) => {
      input.value = `${String(Date.now() - 60_000)}.made-up-made-up-made-up-made-up-made-up-ab`;
    });
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(bot.getByRole('status')).toHaveText(site.contact.thanks);
    expect(new URL(bot.url()).search).toBe('?sent=write');

    // Nothing reached the studio: no enquiry in any list, and no email.
    for (const view of ['new', 'suspect', 'archived']) {
      await page.goto(`/studio/${studio.slug}/leads?view=${view}`);
      await expect(page.getByRole('link', { name: /Fqpex|Xuqcbx/ })).toHaveCount(0);
    }
    await page.goto(`/studio/${studio.slug}/leads`);
    await expect(page.getByRole('link', { name: /New \(0\)/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Suspected spam \(0\)/ })).toBeVisible();
    await shot(page, testInfo, 'lead-spam-02-nothing-arrived');
    await page.waitForTimeout(2_500);
    const told = (await emailsTo(page.request, email)).filter((mail) =>
      mail.Subject.startsWith('New enquiry'),
    );
    expect(told).toEqual([]);
    await bot.context().close();
  });
});
