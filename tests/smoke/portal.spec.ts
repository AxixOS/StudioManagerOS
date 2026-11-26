import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { FIXTURE, seedInvoicing } from './support/invoicing.ts';
import { violationsOn } from './support/a11y.ts';
import { countAfterWaiting, waitForEmail } from './support/mailbox.ts';
import { issueFromBooking } from './support/payments.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/**
 * The client portal on the studio's own site (ADR 0053): an address asks for a
 * link and every address hears the same; the link opens nothing until its
 * button is pressed, and only once; the client sees their invoice and their
 * booking; signing out ends it.
 */
test.describe('portal', () => {
  test.describe.configure({ timeout: 240_000 });

  test('a client asks for a link, signs in once, sees their own records, and signs out', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { booking: true });
    const seeded = await seedInvoicing(email, studio.slug);
    const number = await issueFromBooking(page, studio.slug, seeded.sessionDay);
    const eva = `eva.huber.${studio.slug}@example.org`;
    const stranger = `nobody.${studio.slug}@example.org`;

    const client = await (await browser.newContext()).newPage();
    const portal = siteUrl(site.host, '/_portal');
    await client.goto(portal);
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await shot(client, testInfo, 'portal-01-sign-in');
    // The portal is part of the public site: WCAG 2.2 AA, as every public page (ADR 0031).
    expect(await violationsOn(client)).toEqual([]);

    // An address the studio does not know hears the same, and nothing is sent.
    await client.getByLabel('Email address').fill(stranger);
    await client.getByRole('button', { name: 'Send a sign-in link' }).click();
    const answer = client.getByRole('status');
    await expect(answer).toContainText('If');
    const said = await answer.innerText();
    expect(await countAfterWaiting(page.request, stranger)).toBe(0);

    await client.getByLabel('Email address').fill(eva);
    await client.getByRole('button', { name: 'Send a sign-in link' }).click();
    await expect(client.getByRole('status')).toHaveText(said);
    await shot(client, testInfo, 'portal-02-asked');
    const mail = await waitForEmail(page.request, eva, 'Your sign-in link for', 40_000);

    // The link's page asks for a press: looking at it signs nobody in.
    await client.goto(mail.link);
    await client.goto(portal);
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await client.goto(mail.link);
    await shot(client, testInfo, 'portal-03-link');
    expect(await violationsOn(client)).toEqual([]);
    await client.getByRole('button', { name: 'Sign in' }).click();
    await expect(client.getByText(`Signed in as ${eva}`)).toBeVisible();
    await expect(client.getByText(`Invoice ${number}`)).toBeVisible();
    await expect(client.getByText(/Portrait session/)).toBeVisible();
    await expect(client.getByText('No galleries yet.')).toBeVisible();
    await shot(client, testInfo, 'portal-04-home');
    expect(await violationsOn(client)).toEqual([]);

    // The front page names documents and their amounts, nothing else of them: no account, no VAT number.
    const html = await client.content();
    expect(html).not.toContain(FIXTURE.iban);
    expect(html).not.toContain('ATU00000000');

    // The link worked once.
    const again = await (await browser.newContext()).newPage();
    await again.goto(mail.link);
    await expect(again.getByRole('status')).toHaveText(
      'This link has been used already. A new one can be sent from the sign-in page.',
    );
    await expect(again.getByRole('button', { name: 'Sign in' })).toHaveCount(0);

    // Signing out ends the session.
    await client.getByRole('button', { name: 'Sign out' }).click();
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await client.goto(portal);
    await expect(client.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await shot(client, testInfo, 'portal-05-signed-out');
  });
});
