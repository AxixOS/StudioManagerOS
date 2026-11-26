import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { waitForEmail } from './support/mailbox.ts';
import {
  bookOnSite,
  deliveryOf,
  makeSequence,
  makeTemplate,
  postInbound,
} from './support/messages.ts';
import { shot } from './support/screens.ts';
import { seedSite } from './support/site.ts';

/**
 * Phase 17's second line (ADR 0059): a client's reply arrives through the
 * inbound webhook in that client's thread in the CRM. She answers the email a
 * sequence sent her; the webhook is signed as Resend signs, and what she wrote
 * stands under her name, as text. Mail written to the studio's own inbound
 * address by somebody unknown waits in the inbox, unfiled.
 */
test.describe('inbound email', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a client’s reply arrives through the inbound webhook in her thread', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });
    const client = `jana.koch.${studio.slug}@example.org`;
    await makeTemplate(page, studio.slug, {
      name: 'Welcome',
      kind: 'service',
      subject: 'Welcome, [Client First Name]',
      body: 'Hello [Client First Name],\n\nAny questions before your session? Just reply.',
    });
    await makeSequence(page, studio.slug, {
      name: 'Welcome at once',
      steps: [{ template: 'Welcome', minutes: 0 }],
    });
    await page.getByRole('button', { name: 'Switch on' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Switch on' }).click();
    await expect(page.getByText('On: its emails go out.')).toBeVisible();

    await bookOnSite(browser, site, { name: 'Jana Koch', email: client });
    const welcome = await waitForEmail(page.request, client, 'Welcome, Jana', 120_000, false);
    const { replyTo } = await deliveryOf(page.request, welcome.id);
    expect(replyTo).not.toBeNull();

    // She answers; the provider posts it to the jobs app.
    const reply = await postInbound(page.request, {
      from: `Jana Koch <${client}>`,
      to: replyTo ?? '',
      subject: 'Re: Welcome, Jana',
      text: 'Can we bring our dog?\nHe is very calm.',
    });
    expect(reply).toEqual({ status: 200, filed: 'client' });

    // In the CRM it stands in her thread, under what the studio sent her.
    await page.goto(`/studio/${studio.slug}/clients`);
    await page.getByRole('link', { name: 'Jana Koch' }).click();
    const thread = page.getByRole('heading', { name: 'Emails' }).locator('..');
    await expect(thread.getByText('From the studio')).toBeVisible();
    await expect(thread.getByText('From the client')).toBeVisible();
    await expect(thread.getByText('Can we bring our dog?', { exact: false })).toBeVisible();
    await shot(page, testInfo, 'inbound-email-01-thread');
    expect(await violationsOn(page)).toEqual([]);

    // Somebody unknown writes to the studio's own address: it waits in the inbox, unfiled.
    const stranger = await postInbound(page.request, {
      from: `someone.${studio.slug}@example.org`,
      to: `${studio.slug}@inbound.localhost`,
      subject: 'Do you photograph weddings?',
      text: 'We marry in June.',
    });
    expect(stranger).toEqual({ status: 200, filed: 'inbox' });
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('link', { name: 'Messages' }).click();
    await expect(page.getByText('Do you photograph weddings?', { exact: false })).toBeVisible();
    await expect(page.getByText('Not matched to a client.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Jana Koch' })).toBeVisible();
    await shot(page, testInfo, 'inbound-email-02-inbox');
  });
});
