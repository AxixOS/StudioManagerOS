import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

test.describe('passkey', () => {
  test('a person adds a passkey and signs in with it, without any email', async ({
    page,
  }, testInfo) => {
    // Chrome's own virtual authenticator stands in for a fingerprint reader:
    // it holds the key and confirms "the user is present" on its own.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('WebAuthn.enable');
    await devtools.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    const { studio } = await signUpWithStudio(page, testInfo);

    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
    await expect(page.getByText('No passkeys yet.')).toBeVisible();
    await shot(page, testInfo, 'passkey-01-account');

    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await expect(page.getByText('Passkey added.')).toBeVisible();
    await expect(page.getByText(/^Added on /)).toBeVisible();
    await shot(page, testInfo, 'passkey-02-passkey-added');

    // Sign out, then come back with the passkey alone.
    await page.goto(`/studio/${studio.slug}`);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await shot(page, testInfo, 'passkey-03-sign-in-with-passkey');

    await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
    await expect(page).toHaveURL(new RegExp(`/studio/${studio.slug}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: `Welcome to ${studio.name}` }),
    ).toBeVisible();
    await shot(page, testInfo, 'passkey-04-signed-in');

    // Removing a passkey cannot be undone, so it asks first, in the app's own dialog.
    await page.goto('/account');
    await page.getByRole('button', { name: /^Remove the passkey added on / }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Remove this passkey?' });
    await expect(confirm).toBeVisible();
    await shot(page, testInfo, 'passkey-05-confirm-removal');
    await confirm.getByRole('button', { name: 'Remove passkey' }).click();
    await expect(page.getByText('Passkey removed.')).toBeVisible();
    await expect(page.getByText('No passkeys yet.')).toBeVisible();
  });
});
