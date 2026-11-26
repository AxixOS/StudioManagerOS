import { expect, test } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { feed, openImport, readWebsite } from './support/onboarding.ts';
import { fixtureSite, SMOKE_BASE_URL } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { hostOf, siteUrl } from './support/site.ts';

/**
 * A website that cannot be read, each for a different reason. The studio is
 * told which one it is and what it can do about it, in so many words, and
 * nothing is built from nothing.
 */
const CASES = [
  {
    step: 'turned-away',
    address: fixtureSite('blocked'),
    what: 'The website answered, and turned our reader away.',
    next: 'Our reader says honestly what it is and does not pretend to be a browser, so this site cannot be read.',
  },
  {
    step: 'closed-to-robots',
    address: fixtureSite('private'),
    what: 'The website asks robots not to read it, and our reader keeps to that.',
    next: 'If it is your site, you can allow our reader there and try again.',
  },
  {
    step: 'too-little-text',
    address: fixtureSite('empty'),
    what: 'The pages could be read, and there is too little text on them to build from.',
    next: 'Nothing was invented to fill the gap.',
  },
  {
    step: 'built-by-scripts',
    address: fixtureSite('scripted'),
    what: 'The pages are put together by scripts in the browser, and our reader does not run scripts.',
    next: 'This site cannot be brought over by reading it.',
  },
  {
    step: 'not-a-web-page',
    address: fixtureSite('download'),
    what: 'What answered at this address is not a web page.',
    next: 'Please give the address of the homepage.',
  },
  {
    // The application itself, on this machine. The reader goes to public addresses only.
    step: 'not-public',
    address: `${SMOKE_BASE_URL}/sign-in`,
    what: 'This address is not on the public internet.',
    next: 'Only a website that anybody can open is read.',
  },
  {
    // A name under `.invalid` never exists: the top-level domain is set aside for exactly this.
    step: 'no-answer',
    address: 'http://no-such-studio.invalid/',
    what: 'The website did not answer.',
    next: 'Please check the address, or try again later.',
  },
] as const;

test.describe('onboarding refusal', () => {
  test.describe.configure({ timeout: 120_000 });

  CASES.forEach(({ step, address, what, next }, index) => {
    test(`a website that cannot be read is refused with the exact reason: ${step}`, async ({
      page,
      browser,
    }, testInfo) => {
      const { studio } = await signUpWithStudio(page, testInfo);
      await openImport(page, studio.slug);
      await readWebsite(page, address);

      // The reason, what it means, and what the studio can do. Not "something went wrong".
      const refusal = page.getByRole('alert').filter({ hasText: 'No draft was written' });
      await expect(refusal).toBeVisible({ timeout: 90_000 });
      await expect(refusal).toContainText(what);
      await expect(refusal).toContainText(next);
      // The feed ends with the same reason, after whatever was done before it.
      await expect(feed(page).getByRole('listitem').last()).toContainText(what);
      await expect(page.getByRole('region', { name: 'Your draft' })).toHaveCount(0);
      await shot(
        page,
        testInfo,
        `onboarding-refusal-${String(index + 1).padStart(2, '0')}-${step}`,
      );

      // Nothing was built: the site has no page, and the studio's address shows nothing.
      await page.getByRole('link', { name: 'Pages and look' }).click();
      await expect(page.getByText('This site has no pages yet.')).toBeVisible();
      const stranger = await (await browser.newContext()).newPage();
      expect((await stranger.goto(siteUrl(hostOf(studio.slug))))?.status()).toBe(404);
      await stranger.context().close();

      // The attempt counted, and the address is kept for the next try.
      await page.getByRole('link', { name: 'Bring over a website' }).click();
      await expect(page.getByText('1 of 5 attempts used.')).toBeVisible();
      await expect(page.getByLabel('Address of your website')).toHaveValue(address);
    });
  });

  test('what is not an address is given back before anything is read, and a second attempt has to wait', async ({
    page,
  }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    await openImport(page, studio.slug);

    await readWebsite(page, 'our studio website');
    await expect(page.getByText('This is not the address of a website.')).toBeVisible();
    // What was typed stays in the field, and no attempt was counted.
    await expect(page.getByLabel('Address of your website')).toHaveValue('our studio website');
    await expect(page.getByText('0 of 5 attempts used.')).toBeVisible();
    await shot(page, testInfo, 'onboarding-refusal-08-not-an-address');

    await readWebsite(page, fixtureSite('empty'));
    await expect(page.getByRole('alert').filter({ hasText: 'No draft was written' })).toBeVisible({
      timeout: 90_000,
    });

    // Each attempt costs something, so the next one waits a minute and a half, whoever asks.
    await readWebsite(page, fixtureSite('lichtwerk'));
    await expect(page.getByText('A website is read at most once every 90 seconds.')).toBeVisible();
    await expect(page.getByText('1 of 5 attempts used.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Your draft' })).toHaveCount(0);
  });
});
