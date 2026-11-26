import { PALETTES } from '@studio/core/site';
import { demoSites, demoStudios } from '@studio/db/local';
import { expect, test, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { SMOKE_BASE_URL } from './support/ports.ts';
import { shot, showLazyPictures } from './support/screens.ts';
import { blocksOn, cssVariable, hostOf, rgb, seedSite, siteUrl } from './support/site.ts';

const atelier = { ...demoStudios.a, colours: PALETTES.atelier.tokens };
const harbour = { ...demoStudios.b, colours: PALETTES.onyx.tokens };

/** Everything the browser complains about while a page loads. A public page must load clean. */
function problemsOf(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`failed: ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
  return problems;
}

test.describe('site', () => {
  test('a studio’s site renders from blocks on its own host, in its own colours @public', async ({
    page,
  }, testInfo) => {
    const problems = problemsOf(page);
    const home = await page.goto(siteUrl(atelier.host));
    expect(home?.status()).toBe(200);

    // The page is the studio's own: its language, its layout, its colours.
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'classic');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Bilder, die bleiben' }),
    ).toBeVisible();
    expect(await cssVariable(page, '--site-brand')).toBe(atelier.colours.brand);
    await expect(page.locator('body')).toHaveCSS('background-color', rgb(atelier.colours.ground));
    await expect(page.getByRole('link', { name: 'Preise ansehen' }).first()).toHaveCSS(
      'background-color',
      rgb(atelier.colours.brand),
    );

    // And it is drawn from its stored blocks, in their order, by the one renderer.
    const homeBlocks = demoSites.a.pages[0]?.blocks.map((block) => block.type);
    expect(await blocksOn(page)).toEqual(homeBlocks);
    await shot(page, testInfo, 'site-01-home');

    // The menu leads to another page of the same site.
    await page
      .getByRole('navigation', { name: 'Menü' })
      .getByRole('link', { name: 'Preise' })
      .click();
    await expect(page).toHaveURL(siteUrl(atelier.host, '/preise'));
    await expect(page.getByRole('heading', { level: 1, name: 'Preise' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Familienshooting/ })).toContainText(/290\s€/);
    await expect(
      page.getByRole('row', { name: /Babybauch und Neugeborenes als Serie/ }),
    ).toContainText('Preis auf Anfrage');
    await shot(page, testInfo, 'site-02-prices');

    // The same page in the site's other language.
    await page
      .getByRole('navigation', { name: 'Sprachen' })
      .getByRole('link', { name: 'English' })
      .click();
    await expect(page).toHaveURL(siteUrl(atelier.host, '/en/prices'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('row', { name: /Family session/ })).toContainText('€290');
    await shot(page, testInfo, 'site-03-prices-in-english');

    // Another studio, on its own host, looks nothing like the first.
    await page.goto(siteUrl(harbour.host));
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'editorial');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Portraits in sea light' }),
    ).toBeVisible();
    expect(await cssVariable(page, '--site-brand')).toBe(harbour.colours.brand);
    await expect(page.locator('body')).toHaveCSS('background-color', rgb(harbour.colours.ground));
    await expect(page.getByText('Atelier Nord')).toHaveCount(0);
    await shot(page, testInfo, 'site-04-another-studio');

    expect(problems).toEqual([]);
  });

  test('an address that is not a page is a real 404, in the studio’s own frame @public', async ({
    page,
  }, testInfo) => {
    const missing = await page.goto(siteUrl(atelier.host, '/gibt-es-nicht'));
    expect(missing?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Diese Seite gibt es nicht' }),
    ).toBeVisible();
    // Still this studio's site: its menu, its colours, and a way home.
    await expect(page.getByRole('navigation', { name: 'Menü' }).getByRole('link')).toHaveCount(5);
    await expect(page.locator('body')).toHaveCSS('background-color', rgb(atelier.colours.ground));
    await expect(page.getByRole('link', { name: 'Zur Startseite' })).toHaveAttribute('href', '/');
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
    await shot(page, testInfo, 'site-05-not-found');

    // Under the English homepage, the answer is English.
    const english = await page.goto(siteUrl(atelier.host, '/en/no-such-page'));
    expect(english?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This page does not exist' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'To the homepage' })).toHaveAttribute(
      'href',
      '/en',
    );

    // These are not pages either, however close they come to one.
    for (const path of ['/preise/extra', '/wp-login.php', '/preise.html', '/Gibt-Es-Nicht']) {
      expect((await page.goto(siteUrl(atelier.host, path)))?.status(), path).toBe(404);
    }

    // A host no studio answers on has no site at all.
    const nobody = await page.goto(siteUrl('nobody.localhost'));
    expect(nobody?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'No site at this address' })).toBeVisible();
    await expect(page.getByText('Atelier Nord')).toHaveCount(0);
  });

  test('a page keeps its shape while its pictures are still on their way @public', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Every picture arrives a second late, as a photograph does on a slow connection.
    await page.route('**/demo-media/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    // The browser reports every time something visible moves without the reader causing it.
    await page.addInitScript(() => {
      const moved: number[] = [];
      Object.assign(window, { layoutShifts: moved });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) moved.push(shift.value);
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    for (const [key, site] of Object.entries(demoSites) as ['a' | 'b', (typeof demoSites)['a']][]) {
      for (const demo of site.pages) {
        const where = `${demoStudios[key].slug}${demo.path}`;
        // The first paint is what a visitor first sees: styled text, and pictures still to come.
        // (Measuring any earlier would read sizes before the stylesheet has been applied.)
        await page.goto(siteUrl(demoStudios[key].host, demo.path), { waitUntil: 'commit' });
        await page.waitForFunction(() =>
          performance.getEntriesByName('first-contentful-paint').some(Boolean),
        );
        await expect(page.getByRole('heading', { level: 1 }), where).toBeVisible();
        const place = await page
          .locator('main img')
          .evaluateAll((images) =>
            images.map((image) => Math.round(image.getBoundingClientRect().height)),
          );
        await page.waitForLoadState('load');
        await showLazyPictures(page);

        // Each picture's place was kept free at its full height before it arrived...
        const filled = await page
          .locator('main img')
          .evaluateAll((images) =>
            images.map((image) => Math.round(image.getBoundingClientRect().height)),
          );
        expect(place, where).toEqual(filled);
        // ...so nothing on the page moved.
        const moved = await page.evaluate(() =>
          (window as unknown as { layoutShifts: number[] }).layoutShifts.reduce(
            (sum, value) => sum + value,
            0,
          ),
        );
        expect(moved, where).toBeLessThan(0.01);
      }
    }
  });

  test('every page of both demo sites loads clean, block for block', async ({ page }) => {
    const problems = problemsOf(page);
    for (const [key, site] of Object.entries(demoSites) as ['a' | 'b', (typeof demoSites)['a']][]) {
      for (const demo of site.pages) {
        const where = `${demoStudios[key].slug}${demo.path}`;
        const response = await page.goto(siteUrl(demoStudios[key].host, demo.path));
        expect(response?.status(), where).toBe(200);
        expect(await blocksOn(page), where).toEqual(demo.blocks.map((block) => block.type));
        await expect(page.getByRole('heading', { level: 1 }), where).toHaveCount(1);

        // Every picture arrives, at the size the page reserved for it.
        await showLazyPictures(page);
        const broken = await page
          .locator('img')
          .evaluateAll((images) =>
            (images as HTMLImageElement[])
              .filter((image) => image.naturalWidth === 0 || image.alt.trim() === '')
              .map((image) => image.src),
          );
        expect(broken, where).toEqual([]);
      }
    }
    expect(problems).toEqual([]);
  });

  test('a studio’s host never reaches the admin, and the internal route cannot be asked for', async ({
    page,
  }) => {
    // The admin of this very studio exists on the app's host...
    expect((await page.goto(`${SMOKE_BASE_URL}/sign-in`))?.status()).toBe(200);
    // ...and nowhere on the studio's own host.
    for (const path of ['/sign-in', '/start', `/studio/${atelier.slug}`, '/healthz', '/sandbox']) {
      const response = await page.goto(siteUrl(atelier.host, path));
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(
        'Diese Seite gibt es nicht',
      );
    }
    expect((await page.goto(siteUrl(atelier.host, '/api/auth/get-session')))?.status()).toBe(404);

    // The route the proxy rewrites to is not an address anybody can type.
    for (const path of ['/site', `/site/${atelier.host}`, `/site/${atelier.host}/preise`]) {
      const response = await page.request.get(`${SMOKE_BASE_URL}${path}`);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).toBe('Not found');
    }
    // Nor can one studio's host show another studio's site through it.
    const crossed = await page.goto(siteUrl(harbour.host, `/site/${atelier.host}`));
    expect(crossed?.status()).toBe(404);
    await expect(page.getByText('Atelier Nord')).toHaveCount(0);
  });

  test('a page goes live only when the owner approves it, and offline the same way', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const visitor = await (await browser.newContext()).newPage();
    const statusOf = async (path: string): Promise<number | undefined> =>
      (await visitor.goto(siteUrl(site.host, path)))?.status();

    await page.goto(`/studio/${studio.slug}/setup/website`);
    const pages = page.getByRole('region', { name: 'Pages' });
    await expect(pages.getByRole('row', { name: /Home/ })).toContainText('Live');
    await expect(pages.getByRole('row', { name: /Prices/ })).toContainText('Draft');
    await shot(page, testInfo, 'site-06-pages-in-the-admin');
    expect(await statusOf('/')).toBe(200);
    expect(await statusOf('/prices')).toBe(404);

    // Asking to publish shows exactly what would go live. Nothing has changed yet.
    await page.getByRole('button', { name: 'Publish Prices' }).click();
    const preview = page.getByRole('alertdialog', { name: 'Publish this page?' });
    await expect(preview).toBeVisible();
    await expect(preview.getByText(`${site.host}/prices`)).toBeVisible();
    await expect(preview.getByText('nothing: the page is not live yet')).toBeVisible();
    await shot(page, testInfo, 'site-07-publish-preview');
    expect(await statusOf('/prices')).toBe(404);

    await preview.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('Prices is live.')).toBeVisible();
    await expect(pages.getByRole('row', { name: /Prices/ })).toContainText('Live');
    expect(await statusOf('/prices')).toBe(200);
    await expect(visitor.getByRole('heading', { level: 1, name: 'Prices' })).toBeVisible();
    // It joined the menu the moment it went live.
    await visitor.goto(siteUrl(site.host));
    await expect(visitor.getByRole('navigation', { name: 'Menu' })).toContainText('Prices');
    await shot(visitor, testInfo, 'site-08-live-on-its-own-host');

    // Cancelling a preview changes nothing.
    await page.getByRole('button', { name: 'Take Prices offline' }).click();
    const offline = page.getByRole('alertdialog', { name: 'Take this page offline?' });
    await offline.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Nothing was changed.')).toBeVisible();
    expect(await statusOf('/prices')).toBe(200);

    await page.getByRole('button', { name: 'Take Prices offline' }).click();
    await offline.getByRole('button', { name: 'Approve & take offline' }).click();
    await expect(page.getByText('Prices is offline.')).toBeVisible();
    await expect(pages.getByRole('row', { name: /Prices/ })).toContainText('Draft');
    expect(await statusOf('/prices')).toBe(404);
    await visitor.context().close();
  });

  test('the look of a site changes when the owner approves the new one', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const visitor = await (await browser.newContext()).newPage();
    const brandOnSite = async (): Promise<string> => {
      await visitor.goto(siteUrl(hostOf(studio.slug)));
      return cssVariable(visitor, '--site-brand');
    };
    expect(await brandOnSite()).toBe(PALETTES.atelier.tokens.brand);

    await page.goto(`/studio/${studio.slug}/setup/website`);
    await page.getByRole('radio', { name: /Editorial/ }).check({ force: true });
    await page.getByRole('radio', { name: /Onyx/ }).check({ force: true });
    await shot(page, testInfo, 'site-09-choosing-a-look');
    await page.getByRole('button', { name: 'Apply this look' }).click();

    const preview = page.getByRole('alertdialog', { name: 'Change the look of the live site?' });
    await expect(preview.getByText(site.host)).toBeVisible();
    await expect(preview.getByText('Classic · Atelier')).toBeVisible();
    await expect(preview.getByText('Editorial · Onyx')).toBeVisible();
    await shot(page, testInfo, 'site-10-look-preview');
    // Nothing is public until a person approves.
    expect(await brandOnSite()).toBe(PALETTES.atelier.tokens.brand);

    await preview.getByRole('button', { name: 'Approve & change' }).click();
    await expect(page.getByText('The new look is live.')).toBeVisible();
    expect(await brandOnSite()).toBe(PALETTES.onyx.tokens.brand);
    await expect(visitor.locator('html')).toHaveAttribute('data-layout', 'editorial');
    await expect(visitor.locator('body')).toHaveCSS(
      'background-color',
      rgb(PALETTES.onyx.tokens.ground),
    );
    await shot(visitor, testInfo, 'site-11-the-new-look');
    await visitor.context().close();
  });
});
