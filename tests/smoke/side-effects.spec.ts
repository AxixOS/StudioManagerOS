/**
 * Non-negotiable 5: a preview deployment must be unable to contact a real
 * person. These tests run against a second copy of the application, started
 * with APP_ENV=preview, and do the same things as the other specs: sign up by
 * link, invite a colleague. Every email must end up in the sandbox, and the
 * mail catcher must receive nothing at all.
 */
import { product } from '@studio/config/product';
import { expect, test } from '@playwright/test';
import { address, createStudio, requestSignInLink, unique } from './support/flows.ts';
import { countAfterWaiting } from './support/mailbox.ts';
import { PREVIEW_BASE_URL } from './support/ports.ts';
import { shot } from './support/screens.ts';

test.describe('side effects on a preview', () => {
  test.use({ baseURL: PREVIEW_BASE_URL });

  test('signing up and inviting put every email in the sandbox and none in a mailbox', async ({
    page,
  }, testInfo) => {
    const tag = unique(testInfo);
    // Addresses that look like real people's. On a preview they must be harmless.
    const owner = address('a.real.owner', tag);
    const colleague = address('a.real.client', tag);

    await page.goto('/sign-in');
    await expect(page.getByText('This is a preview: no email leaves it.')).toBeVisible();
    await requestSignInLink(page, owner);
    await shot(page, testInfo, 'side-effects-01-preview-sign-in');

    // The sign-in link is waiting in the sandbox inbox instead of a mailbox.
    await page.getByRole('link', { name: 'Open the sandbox inbox' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sandbox inbox' })).toBeVisible();
    const signIn = page.getByRole('region', { name: `Sign in to ${product.name}` }).filter({
      hasText: owner,
    });
    // The job captures the email a moment after the request, so check again until it has.
    await expect(async () => {
      await page.getByRole('link', { name: 'Check again' }).click();
      await expect(signIn).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await shot(page, testInfo, 'side-effects-02-sandbox-inbox');
    await signIn.getByRole('link').first().click();

    const studio = await createStudio(page, tag);
    // On a preview the sidebar offers the studio's sandbox outbox.
    const sidebar = page.getByRole('navigation', { name: 'Studio navigation' });
    await expect(sidebar.getByRole('link', { name: 'Sandbox Outbox' })).toBeVisible();

    await page.goto(`/studio/${studio.slug}/setup/team`);
    await page.getByRole('button', { name: 'Invite a colleague' }).click();
    const form = page.getByRole('dialog', { name: 'Invite a colleague' });
    await form.getByLabel('Email address').fill(colleague);
    await form.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Approve & send' }).click();
    await expect(page.getByText(`Invitation sent to ${colleague}.`)).toBeVisible();

    await sidebar.getByRole('link', { name: 'Sandbox Outbox' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sandbox outbox' })).toBeVisible();
    const invitation = page.getByRole('region', {
      name: `You're invited to ${studio.name} on ${product.name}`,
    });
    // The job runs a moment after the approval, so look again until it has.
    await expect(async () => {
      await page.reload();
      await expect(invitation).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(invitation).toContainText(colleague);
    await shot(page, testInfo, 'side-effects-03-studio-sandbox-outbox');

    // Zero provider calls: the only mail catcher of this run never heard of either address.
    expect(await countAfterWaiting(page.request, owner)).toBe(0);
    expect(await countAfterWaiting(page.request, colleague, 0)).toBe(0);
  });
});

test.describe('side effects outside a preview', () => {
  test('the sandbox inbox does not exist where email is caught by the mail catcher', async ({
    page,
  }) => {
    const response = await page.goto('/sandbox');
    expect(response?.status()).toBe(404);
    await page.goto('/sign-in');
    await expect(page.getByText('This is a preview')).toHaveCount(0);
  });
});
