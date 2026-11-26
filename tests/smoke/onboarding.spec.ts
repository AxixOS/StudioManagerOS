import { expect, test, type Locator } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { signUpWithStudio } from './support/flows.ts';
import { library, openPhotographs } from './support/library.ts';
import { feed, openImport, readWebsite } from './support/onboarding.ts';
import { fixtureSite, SMOKE } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { hostOf, siteUrl } from './support/site.ts';

test.describe('onboarding', () => {
  // A website is read page by page and its photographs are brought over and encoded: more than a minute.
  test.describe.configure({ timeout: 240_000 });

  test('the address of a studio’s website becomes a draft with its services and only its stated prices, and is live once the owner approves', async ({
    page,
    browser,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    const host = hostOf(studio.slug);
    // Somebody who knows nothing but the studio's address.
    const stranger = await (await browser.newContext()).newPage();
    const statusOf = async (path: string): Promise<number | undefined> =>
      (await stranger.goto(siteUrl(host, path)))?.status();

    await openImport(page, studio.slug);
    await expect(page.getByText('0 of 5 attempts used.')).toBeVisible();
    await shot(page, testInfo, 'onboarding-01-address');

    await readWebsite(page, fixtureSite('lichtwerk'));
    const draft = page.getByRole('region', { name: 'Your draft' });
    await expect(draft).toBeVisible({ timeout: 180_000 });

    // The feed says what was done, line by line, and every number in it was counted:
    // six pages on the site, one of them closed to robots; one with a part that a script
    // fills in; reviews by clients on one; eight photographs, one without a description and
    // three with the studio's name for one, which describes none of them.
    await expect(feed(page).getByRole('listitem')).toContainText([
      `Opening lichtwerk.localhost:${String(SMOKE.fixturesPort)}.`,
      'Read 5 pages, and left 1 unread: the site asks robots to keep out of it, or it did not load. On 1 page a script fills in part of the content in the browser. Our reader runs no scripts, so what stands there could not be read. Your clients’ reviews were left out: they are their words, not the studio’s.',
      'Found 3 services: Familienshooting, Neugeborenen-Shooting, Business-Porträt. The site states a price for 3 of them.',
      'Found 8 photographs on the pages, and brought 8 into your library. 4 came with a description and can be on a page.',
      'Google shows 4.8 stars from 120 reviews for this website.',
      // The four without one get a description drafted by a model, as a suggestion (decision 8c).
      'Drafted a description for 4 of 4 photographs that came without one. They are suggestions in your library: none is used until you take it or write your own.',
      'Wrote the opening words anew, from the facts on your pages only.',
      'Wrote 3 pages as drafts, and put 3 services on your list. Nothing is public yet.',
    ]);
    const fact = (label: string): Locator => draft.locator(`dt:text-is("${label}") + dd`);
    await expect(fact('Pages read')).toHaveText('5');
    await expect(fact('Services found')).toHaveText('3');
    await expect(fact('Stated prices taken over')).toHaveText('3');
    await expect(fact('Photographs on the draft pages')).toHaveText('4');
    await expect(fact('Left out, because your pages do not state it')).toHaveText('0');
    await expect(fact('Google rating')).toHaveText('4.8 stars from 120 reviews');
    await expect(fact('Pages written').getByRole('listitem')).toHaveText([
      'Startseite /',
      'Preise /preise',
      'Kontakt /kontakt',
    ]);
    await expect(page.getByText('1 of 5 attempts used.')).toBeVisible();
    await shot(page, testInfo, 'onboarding-02-feed-and-draft');

    // A draft is a draft: the studio's address shows nothing yet.
    expect(await statusOf('/')).toBe(404);
    expect(await statusOf('/preise')).toBe(404);

    // The way to look at it is a link. Its secret leaves the address the moment it is opened.
    await draft.getByRole('button', { name: 'Make a preview link' }).click();
    const link = await draft.getByRole('link', { name: 'Open the preview' }).getAttribute('href');
    expect(link?.startsWith(`${siteUrl(host)}?preview=`)).toBe(true);
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(link ?? '');
    await expect(guest).toHaveURL(siteUrl(host));
    const banner = guest.getByRole('complementary', { name: 'Preview' });
    await expect(banner).toContainText('This is a preview of drafts.');

    // Built from blocks, in the site's own language, with what the site says and nothing else.
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText(
      'Familienshooting, Neugeborenen-Shooting und mehr',
    );
    const services = guest.locator('[data-block="services"]');
    for (const name of ['Familienshooting', 'Neugeborenen-Shooting', 'Business-Porträt']) {
      await expect(services.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(guest.locator('[data-block="trust-facts"]')).toContainText('4,8');
    await expect(guest.locator('[data-block="trust-facts"]')).toContainText('120');
    // The four photographs the site described, each once. The other four stay in the library.
    await expect(guest.locator('main img')).toHaveCount(4);
    // The sentence that opens the page is not said again further down.
    await expect(guest.getByText('Unser Studio liegt im Dachgeschoss')).toHaveCount(1);
    await shot(guest, testInfo, 'onboarding-03-preview-home');

    // The price list holds the three prices the site states, each under the name its own line
    // gives it: the third is a price for teams and says so. No other number became a price:
    // not the 500 euros a client mentions, not the year 2014, not the 1.400 families, and
    // not the credit of 30 euros towards an order.
    await guest.getByRole('link', { name: 'Preise', exact: true }).click();
    await expect(guest).toHaveURL(siteUrl(host, '/preise'));
    const prices = guest.locator('[data-block="price-list"] tbody');
    await expect(prices.locator('th')).toHaveText([
      'Familienshooting',
      'Neugeborenen-Shooting',
      'Business-Porträt für Teams',
    ]);
    await expect(prices.locator('td')).toHaveText(['290 €', 'ab 340 €', 'ab 1.890 €']);
    await expect(guest.locator('main')).not.toContainText(/500|2014|1\.400|Gutschrift|\b30\s€/);
    await shot(guest, testInfo, 'onboarding-04-preview-prices');

    // The link shows the drafts to its holder only, and leaving the preview ends it.
    expect(await statusOf('/preise')).toBe(404);
    await guest.getByRole('link', { name: 'Leave the preview' }).click();
    await expect(banner).toHaveCount(0);
    await expect(guest.locator('[data-block="price-list"]')).toHaveCount(0);

    // Publishing only asks. The confirmation names the site and every address that would go live.
    await draft.getByRole('button', { name: 'Publish the site' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Publish the whole site?' });
    await expect(confirm).toContainText(host);
    await expect(confirm).toContainText('/, /kontakt, /preise');
    await shot(page, testInfo, 'onboarding-05-publish-preview');
    expect(await statusOf('/')).toBe(404);

    await confirm.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('3 pages are live.')).toBeVisible();
    await expect(draft.getByText('Everything in this draft is live.')).toBeVisible();
    // The card no longer calls it a draft nobody sees.
    await expect(draft).toContainText('It has been published.');
    await expect(draft).not.toContainText('visitors see none of it');
    await shot(page, testInfo, 'onboarding-06-published');

    // Live on the studio's own host, for anybody, and accessible as every public page must be.
    expect(await statusOf('/')).toBe(200);
    await expect(stranger.getByRole('heading', { level: 1 })).toHaveText(
      'Familienshooting, Neugeborenen-Shooting und mehr',
    );
    await expect(stranger.getByRole('complementary', { name: 'Preview' })).toHaveCount(0);
    expect(await violationsOn(stranger)).toEqual([]);
    await shot(stranger, testInfo, 'onboarding-07-live-on-its-own-host');
    expect(await statusOf('/preise')).toBe(200);
    await expect(stranger.locator('[data-block="price-list"] tbody td')).toHaveText([
      '290 €',
      'ab 340 €',
      'ab 1.890 €',
    ]);
    expect(await violationsOn(stranger)).toEqual([]);
    expect(await statusOf('/kontakt')).toBe(200);
    await expect(stranger.getByRole('link', { name: 'hallo@lichtwerk.example' })).toBeVisible();
    expect(await violationsOn(stranger)).toEqual([]);

    // The studio's own list starts with what the site offers. A price is there only where the
    // site states it for the service itself: 1.890 is for teams, so that service has none.
    await page.getByRole('link', { name: 'Look through your services and prices' }).click();
    const offered = page.getByRole('region', { name: 'What you offer' });
    const row = (name: string): Locator => offered.getByRole('row', { name: new RegExp(name) });
    await expect(row('Familienshooting')).toContainText('€290');
    await expect(row('Neugeborenen-Shooting')).toContainText('from €340');
    await expect(row('Business-Porträt')).toContainText('No price stated');
    await expect(offered.getByText('From your website')).toHaveCount(3);
    await expect(
      page.getByRole('status').filter({ hasText: 'read from your old website' }),
    ).toContainText('3 entries were read from your old website');
    await expect(
      page.getByRole('region', { name: 'Where enquiries come from' }).getByRole('listitem'),
    ).toHaveText(['Google', 'Instagram', 'Referral', 'Website']);
    await shot(page, testInfo, 'onboarding-08-services-from-the-site');

    // In the library, the four drafted descriptions wait as suggestions. One is taken over.
    await openPhotographs(page, studio.slug);
    const suggested = library(page).getByRole('listitem').filter({ hasText: 'Suggested:' });
    await expect(suggested).toHaveCount(4);
    await shot(page, testInfo, 'onboarding-09-suggested-descriptions');
    const first = suggested.first();
    const words = (await first.getByText('Suggested:').locator('..').innerText())
      .replace('Suggested:', '')
      .trim();
    await first.getByRole('button', { name: /^Use the suggested description for / }).click();
    await expect(page.getByText('Description saved.')).toBeVisible();
    await expect(suggested).toHaveCount(3);
    // It is the photograph's description now: in its field, and no longer a suggestion.
    await expect
      .poll(() =>
        library(page)
          .getByRole('textbox')
          .evaluateAll(
            (fields, wanted) =>
              fields.filter((field) => (field as HTMLInputElement).value === wanted).length,
            words,
          ),
      )
      .toBe(1);

    await guest.context().close();
    await stranger.context().close();
  });
});
