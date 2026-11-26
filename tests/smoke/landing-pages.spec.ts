import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import {
  addSection,
  newPage,
  publishFromEditor,
  saved,
  section,
  stickingOutOnAPhone,
} from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { blocksOn, seedSite, siteUrl } from './support/site.ts';

test.describe('landing pages', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a landing page is written in the same editor, drawn by the same renderer, and shows no menu', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });

    // The address follows the name. Nothing is public yet.
    const address = await newPage(page, studio.slug, 'landing', 'Autumn mini sessions');
    expect(address).toBe('/autumn-mini-sessions');
    await shot(page, testInfo, 'landing-pages-01-a-new-page-in-the-editor');

    // The same sections as on any page of the site.
    await addSection(page, 'hero');
    await section(page, /^Opening/)
      .getByLabel('Heading', { exact: true })
      .fill('Twenty minutes in October light');
    await addSection(page, 'cta');
    const call = section(page, /^Call to action/);
    await call.getByLabel('Heading', { exact: true }).fill('Twelve places, one weekend');
    const button = call.getByRole('group', { name: 'Button', exact: true });
    await button.getByLabel('Words on the button').fill('Ask for a place');
    await button.getByLabel('Leads to').fill('mailto:hello@smoke.example');
    await saved(page);
    await shot(page, testInfo, 'landing-pages-02-written');

    const visitor = await (await browser.newContext()).newPage();
    const before = await visitor.goto(siteUrl(site.host, address));
    expect(before?.status()).toBe(404);

    await publishFromEditor(page);

    // Public at its own address, through the one renderer: the same blocks, in their order.
    const after = await visitor.goto(siteUrl(site.host, address));
    expect(after?.status()).toBe(200);
    expect(await blocksOn(visitor)).toEqual(['hero', 'cta']);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(
      'Twenty minutes in October light',
    );
    await expect(visitor.getByRole('link', { name: 'Ask for a place' })).toHaveAttribute(
      'href',
      'mailto:hello@smoke.example',
    );
    // A landing page shows no menu: the one thing it asks for is the only way on.
    await expect(visitor.getByRole('navigation', { name: 'Menu' })).toHaveCount(0);
    expect(await violationsOn(visitor)).toEqual([]);
    await shot(visitor, testInfo, 'landing-pages-03-live-without-a-menu');

    // On a phone: the same page, nothing sideways, and readable by everybody.
    const pocket = await (
      await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
    ).newPage();
    await pocket.goto(siteUrl(site.host, address));
    expect(await blocksOn(pocket)).toEqual(['hero', 'cta']);
    expect(await pocket.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    expect(await violationsOn(pocket)).toEqual([]);
    await shot(pocket, testInfo, 'landing-pages-04-on-a-phone');
    await pocket.context().close();

    // The rest of the site keeps its menu, and the landing page is not in it.
    await visitor.goto(siteUrl(site.host));
    const menu = visitor.getByRole('navigation', { name: 'Menu' });
    await expect(menu.getByRole('link', { name: site.work.title })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Autumn mini sessions' })).toHaveCount(0);

    // The list of pages says what it is.
    await page.goto(`/studio/${studio.slug}/setup/website`);
    const row = page.getByRole('row', { name: /Autumn mini sessions/ });
    await expect(row).toContainText('Landing page');
    await expect(row).toContainText('Live');
    await shot(page, testInfo, 'landing-pages-05-listed-as-a-landing-page');
    // The list is a wide table. On a phone it scrolls inside its card, and the page stays put.
    expect(await stickingOutOnAPhone(page)).toBe(0);
    await visitor.context().close();
  });

  test('an address that is taken, or that is no address, is given back with what was typed', async ({
    page,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    await seedSite(email, studio.slug);
    await page.goto(`/studio/${studio.slug}/setup/website`);
    await page.getByRole('button', { name: 'New page' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a page' });

    await dialog.getByLabel('Name of the page').fill('Prices for weddings');
    await dialog.getByLabel('Address').fill('/prices');
    await dialog.getByRole('button', { name: 'Add and write it' }).click();
    await expect(dialog.getByText('Another page has this address already.')).toBeVisible();
    // What was typed is still there.
    await expect(dialog.getByLabel('Name of the page')).toHaveValue('Prices for weddings');

    await dialog.getByLabel('Address').fill('/Prices für Hochzeiten');
    await dialog.getByRole('button', { name: 'Add and write it' }).click();
    await expect(dialog.getByText(/Use lower-case words joined by hyphens/)).toBeVisible();
    await shot(page, testInfo, 'landing-pages-06-an-address-is-given-back');

    await dialog.getByLabel('Address').fill('prices/weddings');
    await dialog.getByRole('button', { name: 'Add and write it' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Prices for weddings' }),
    ).toBeVisible();
    await expect(page.getByText('/prices/weddings · English')).toBeVisible();
  });
});
