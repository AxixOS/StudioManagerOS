import { expect, test, type Page } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/**
 * Answers every request that would leave this machine with a stand-in, and
 * counts them: no test may reach Google.
 */
async function standInForTheWorld(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.context().route(/^https?:\/\/(?!([a-z0-9-]+\.)?localhost|127\.0\.0\.1)/, (route) => {
    asked.push(new URL(route.request().url()).host);
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* stand-in */' });
  });
  return asked;
}

test.describe('site legal', () => {
  test('a studio says who runs its site, its imprint, privacy policy and booking terms follow, and analytics wait for consent', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const { email, studio } = await signUpWithStudio(page, testInfo);
    // Something can be booked on this site, so it has booking terms once it has a profile.
    const site = await seedSite(email, studio.slug, { booking: true });
    const visitor = await (await browser.newContext()).newPage();
    const asked = await standInForTheWorld(visitor);

    // No profile yet: no legal pages, no notice.
    expect((await visitor.goto(siteUrl(site.host, '/imprint')))?.status()).toBe(404);
    expect((await visitor.goto(siteUrl(site.host, '/terms')))?.status()).toBe(404);

    await page.goto(`/studio/${studio.slug}/setup/website`);
    await page.getByRole('link', { name: 'Legal' }).click();
    // The wording is a draft until a lawyer has checked it, and the screen says so.
    await expect(page.getByRole('note')).toContainText('has not been checked by a lawyer yet');
    const fill = async (label: string, value: string) =>
      page.getByLabel(label, { exact: true }).fill(value);
    await fill('Name of the business', 'Smoke Studio e.U.');
    await fill('Owner or managing director', 'Sam Smoke');
    await fill('Street and number', 'Testgasse 1');
    await fill('Postcode', '1010');
    await fill('Town', 'Wien');
    await fill('Country', 'Österreich');
    await fill('Email', 'hello@smoke.example');
    await fill('VAT number (UID) (optional)', 'ATU00000000');
    await fill('Trade', 'Berufsfotograf');
    await fill('Trade authority', 'Magistratisches Bezirksamt für den 1. Bezirk');
    await fill('What the website is about', 'Information about the studio’s sessions.');
    // A register number without its court is given back, with what was typed.
    await fill('Company register number (optional)', 'FN 000000a');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(
      page.getByText('Give the register number and its court together, or neither.'),
    ).toBeVisible();
    await expect(page.getByLabel('Name of the business', { exact: true })).toHaveValue(
      'Smoke Studio e.U.',
    );
    await fill('Company register number (optional)', '');
    await fill('Google Analytics measurement ID (optional)', 'G-SMOKE1234');
    await shot(page, testInfo, 'site-legal-01-the-profile');

    await page.getByRole('button', { name: 'Continue' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Smoke Studio e.U.');
    await expect(confirm).toContainText('G-SMOKE1234');
    await confirm.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('Your legal pages are up to date.')).toBeVisible();

    // The site asks before it measures anything, and nothing has gone to Google.
    await visitor.goto(siteUrl(site.host));
    const notice = visitor.getByRole('region', { name: 'Cookie notice' });
    await expect(notice).toBeVisible();
    expect(asked).toEqual([]);
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'site-legal-02-asked-first');

    // A no is kept: no notice next time, still nothing sent.
    await notice.getByRole('button', { name: 'Decline' }).click();
    await expect(notice).toBeHidden();
    await visitor.reload();
    await expect(notice).toBeHidden();
    expect(asked).toEqual([]);

    // The footer leads back to the question, and a yes loads the studio's analytics.
    const footer = visitor.getByRole('contentinfo');
    await footer.getByRole('button', { name: 'Cookie settings' }).click();
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Accept' }).click();
    await expect.poll(() => asked).toEqual(['www.googletagmanager.com']);

    // The imprint and the privacy policy, made from the profile, through the one renderer.
    await footer.getByRole('link', { name: 'Imprint' }).click();
    await expect(visitor).toHaveURL(siteUrl(site.host, '/imprint'));
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Imprint');
    await expect(visitor.getByText('VAT number: ATU00000000')).toBeVisible();
    await expect(
      visitor.getByText('Trade authority: Magistratisches Bezirksamt für den 1. Bezirk'),
    ).toBeVisible();
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'site-legal-03-imprint');

    await visitor.goto(siteUrl(site.host, '/privacy'));
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Privacy policy');
    await expect(visitor.getByText('Google Analytics', { exact: false }).first()).toBeVisible();
    await shot(visitor, testInfo, 'site-legal-04-privacy-policy');

    // The booking terms, a draft like the rest, linked from the booking form (ADR 0049).
    await visitor.goto(siteUrl(site.host, site.book.path));
    const block = visitor.locator('[data-block="booking"]');
    await block.getByRole('link', { name: /Portrait session/ }).click();
    await visitor
      .getByRole('navigation', { name: 'Days with free times' })
      .getByRole('link')
      .first()
      .click();
    await expect(block).toContainText('Booking accepts the terms');
    await block.getByRole('link', { name: 'terms', exact: true }).click();
    await expect(visitor).toHaveURL(siteUrl(site.host, '/terms'));
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Terms and conditions');
    await expect(visitor.getByText('Smoke Studio e.U.').first()).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Terms and conditions' })).toBeVisible();
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'site-legal-05-booking-terms');
    await visitor.context().close();
  });
});
