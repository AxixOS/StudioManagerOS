import { product } from '@studio/config/product';
import { expect, test } from '@playwright/test';
import { address, createStudio, requestSignInLink, signInByLink, unique } from './support/flows.ts';
import { waitForEmail } from './support/mailbox.ts';
import { shot } from './support/screens.ts';

test.describe('auth', () => {
  test('an owner signs up by emailed link and lands in their own studio', async ({
    page,
  }, testInfo) => {
    const tag = unique(testInfo);
    const email = address('owner', tag);

    await page.goto('/sign-in');
    await expect(
      page.getByRole('heading', { level: 1, name: `Sign in to ${product.name}` }),
    ).toBeVisible();
    await shot(page, testInfo, 'auth-01-sign-in');

    await requestSignInLink(page, email);
    await expect(page.getByText(email)).toBeVisible();
    await shot(page, testInfo, 'auth-02-check-your-inbox');

    // The email really arrived: it is read from the mail catcher, not assumed.
    const mail = await waitForEmail(page.request, email, `Sign in to ${product.name}`);
    expect(mail.text).toContain('expires in 15 minutes');
    await page.goto(mail.viewUrl);
    await expect(page.getByText(mail.subject).first()).toBeVisible();
    await shot(page, testInfo, 'auth-03-link-in-the-mailbox');

    await page.goto(mail.link);
    await expect(page).toHaveURL(/\/new-studio$/);
    await shot(page, testInfo, 'auth-04-create-your-studio');

    // An answer that is an error keeps what was typed (it once emptied both names).
    await page.getByLabel('Your name').fill('Olive Owner');
    await page.getByLabel('Studio name').fill(`Studio ${tag}`);
    await page.getByRole('button', { name: 'Create studio' }).click();
    await expect(page.getByText('Please choose a currency from the list.')).toBeVisible();
    await expect(page.getByLabel('Your name')).toHaveValue('Olive Owner');
    await expect(page.getByLabel('Studio name')).toHaveValue(`Studio ${tag}`);

    const studio = await createStudio(page, tag);
    await expect(
      page.getByRole('heading', { level: 1, name: `Welcome to ${studio.name}` }),
    ).toBeVisible();

    const sidebar = page.getByRole('navigation', { name: 'Studio navigation' });
    await expect(sidebar.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(sidebar.getByRole('link', { name: 'Studio Profile' })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Team' })).toBeVisible();
    // Sections with nothing built yet are not shown at all.
    await expect(sidebar.getByText('Reach out')).toHaveCount(0);
    await expect(sidebar.getByText('Sell & deliver')).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Vouchers' })).toBeVisible();
    await shot(page, testInfo, 'auth-05-studio-dashboard');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    // Signed out, the studio's address leads back to sign-in.
    await page.goto(`/studio/${studio.slug}`);
    await expect(page).toHaveURL(/\/sign-in\?redirectTo=/);
  });

  test('the studio address follows a name typed before the page was ready', async ({
    page,
  }, testInfo) => {
    await signInByLink(page, address('early', unique(testInfo)));
    await expect(page.getByRole('heading', { name: 'Create your studio' })).toBeVisible();

    // Load the page again with its scripts held back, as on a slow connection.
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/_next/static/**/*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.reload({ waitUntil: 'commit' });
    await page.getByLabel('Studio name').fill('Early Bird Studio');
    // No script has run, so nothing has derived the address yet.
    await expect(page.getByLabel('Studio address')).toHaveValue('');

    release();
    await expect(page.getByLabel('Studio address')).toHaveValue('early-bird-studio');
    await expect(page.getByLabel('Studio name')).toHaveValue('Early Bird Studio');
    await shot(page, testInfo, 'auth-08-address-follows-an-early-name');

    // From here on the address follows the name as it is typed, until it is edited by hand.
    await page.getByLabel('Studio name').fill('Early Bird Portraits');
    await expect(page.getByLabel('Studio address')).toHaveValue('early-bird-portraits');
    await page.getByLabel('Studio address').fill('my-own-address');
    await page.getByLabel('Studio name').fill('Another Name');
    await expect(page.getByLabel('Studio address')).toHaveValue('my-own-address');
  });

  test('a sign-in link works exactly once', async ({ page, browser }, testInfo) => {
    const email = address('once', unique(testInfo));
    const mail = await signInByLink(page, email);
    await expect(page).toHaveURL(/\/new-studio$/);

    // Someone else gets hold of the same link afterwards.
    const stranger = await browser.newContext();
    try {
      const other = await stranger.newPage();
      await other.goto(mail.link);
      await expect(other).toHaveURL(/\/sign-in\?error=/);
      await expect(
        other.getByText('This sign-in link has expired or was already used.'),
      ).toBeVisible();
      await shot(other, testInfo, 'auth-06-used-link-refused');
    } finally {
      await stranger.close();
    }
  });

  test('refuses what is not an email address, in the form', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('not an address');
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByLabel('Email address')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText("This doesn't look right.")).toBeVisible();
  });
});

test.describe('auth, in German', () => {
  test.use({ locale: 'de-AT' });

  test('the sign-in page and the email follow the reader’s language', async ({
    page,
  }, testInfo) => {
    const email = address('inhaber', unique(testInfo));
    await page.goto('/sign-in');
    await expect(
      page.getByRole('heading', { level: 1, name: `Bei ${product.name} anmelden` }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await shot(page, testInfo, 'auth-07-sign-in-german');

    await page.getByLabel('E-Mail-Adresse').fill(email);
    await page.getByRole('button', { name: 'Anmeldelink zusenden' }).click();
    await expect(
      page.getByRole('heading', { name: 'Sieh in deinem Posteingang nach' }),
    ).toBeVisible();

    const mail = await waitForEmail(page.request, email, `Bei ${product.name} anmelden`);
    expect(mail.text).toContain('läuft in 15 Minuten ab');
  });
});
