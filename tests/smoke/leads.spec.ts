import { expect, test, type Page } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/** Nobody fills a form in under 2.5 seconds (ADR 0045): a person who did would be taken for a bot. */
async function likeAPerson(visitor: Page, loadedAt: number): Promise<void> {
  const waited = Date.now() - loadedAt;
  if (waited < 3_000) await visitor.waitForTimeout(3_000 - waited);
}

test.describe('leads', () => {
  test.describe.configure({ timeout: 150_000 });

  test('a visitor’s form becomes an enquiry with its page and campaign, the studio is told, and it becomes a client of a company', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { contact: true });

    // A visitor came from a campaign, to the contact page.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(siteUrl(site.host, '/contact?utm_source=Instagram&utm_campaign=autumn'));
    const loadedAt = Date.now();
    const form = visitor.locator('[data-block="form"]');
    await expect(form.getByRole('heading', { name: site.contact.heading })).toBeVisible();
    expect(await violationsOn(visitor)).toEqual([]);
    await form.getByLabel('Name').fill('Jana Vlček');
    await form.getByLabel('Email').fill('jana.vlcek@example.org');
    await form.getByLabel('Telephone').fill('+43 660 1234567');
    await form.getByLabel('Company').fill('Hofer & Partner GmbH');
    await form.getByLabel('Message').fill('A team portrait for eight people in December?');
    await shot(visitor, testInfo, 'leads-01-the-form');
    await likeAPerson(visitor, loadedAt);
    await form.getByRole('button', { name: 'Send' }).click();

    // The thank-you stands where the form was, on the same page.
    await expect(visitor.getByRole('status')).toHaveText(site.contact.thanks);
    expect(new URL(visitor.url()).pathname).toBe('/contact');
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'leads-02-thanks');

    // The owner hears of it in an email that names the form and the page, not the message.
    const mail = await waitForEmail(page.request, email, 'New enquiry from Jana Vlček');
    expect(mail.text).toContain('through the contact form on the page /contact');
    expect(mail.text).not.toContain('team portrait');
    await page.goto(mail.viewUrl);
    await shot(page, testInfo, 'leads-03-the-email');

    // The email leads to the enquiry, with where it came from.
    await page.goto(mail.link);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jana Vlček');
    await expect(page.getByText('/contact', { exact: true })).toBeVisible();
    await expect(page.getByText('utm_source=Instagram · utm_campaign=autumn')).toBeVisible();
    await expect(page.getByText('A team portrait for eight people in December?')).toBeVisible();
    await shot(page, testInfo, 'leads-04-the-enquiry');

    // Converting says what it will make first, then makes a client linked to a company.
    await page.getByRole('button', { name: 'Make a client' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Company')).toHaveValue('Hofer & Partner GmbH');
    await expect(dialog.getByRole('status')).toContainText('A new client: Jana Vlček');
    await expect(dialog.getByRole('status')).toContainText('A new company: Hofer & Partner GmbH');
    await shot(page, testInfo, 'leads-05-what-converting-makes');
    await dialog.getByRole('button', { name: 'Make a client' }).click();
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jana Vlček');
    await page.getByRole('link', { name: 'Hofer & Partner GmbH' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hofer & Partner GmbH');
    await expect(page.getByRole('link', { name: 'Jana Vlček' })).toBeVisible();
    await shot(page, testInfo, 'leads-06-a-client-of-a-company');

    // The enquiry is in the list of those that became clients, and no longer new.
    await page.goto(`/studio/${studio.slug}/leads`);
    await expect(page.getByRole('link', { name: /New \(0\)/ })).toBeVisible();
    await page.getByRole('link', { name: /Became clients \(1\)/ }).click();
    await expect(page.getByRole('link', { name: /Jana Vlček/ })).toBeVisible();
    await visitor.context().close();
  });

  test('a studio names where enquiries come from, and types in one that came by telephone', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const base = `/studio/${studio.slug}/leads`;
    await page.goto(base);
    await page.getByRole('link', { name: 'Where enquiries come from' }).click();
    await page.getByLabel('New source').fill('Wedding fair');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Wedding fair is added.')).toBeVisible();

    await page.goto(base);
    await page.getByRole('button', { name: 'Type in an enquiry' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Paul Gruber');
    await dialog.getByLabel('Email', { exact: true }).fill('paul.gruber@example.org');
    await dialog.getByLabel('Where it came from').selectOption({ label: 'Wedding fair' });
    await dialog.getByLabel('What they asked (optional)').fill('Rang about a wedding in June.');
    await shot(page, testInfo, 'leads-07-typed-in');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paul Gruber');
    await expect(page.getByText('Typed in', { exact: true })).toBeVisible();
    const enquiry = page.url();

    // Removing the source, with an Undo, leaves the enquiry naming where it came from.
    await page.goto(`${base}/sources`);
    await page.getByRole('button', { name: 'Remove Wedding fair' }).click();
    await expect(page.getByText('Wedding fair was removed.')).toBeVisible();
    await shot(page, testInfo, 'leads-08-a-source-removed-with-undo');
    await page.goto(enquiry);
    await expect(page.getByText('Wedding fair', { exact: true })).toBeVisible();
  });
});
