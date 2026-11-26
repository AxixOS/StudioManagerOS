import { demoSites, demoStudios } from '@studio/db/local';
import { expect, test, type Page } from '@playwright/test';
import { editPage, publishFromEditor, saved, section } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { describe, openPhotographs, upload } from './support/library.ts';
import { cameraJpeg } from './support/photos.ts';
import { SMOKE, SMOKE_BASE_URL } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { addSecondHost, seedSite, siteUrl, testStore } from './support/site.ts';

const A = demoStudios.a;
const B = demoStudios.b;
const originOf = (host: string): string => `http://${host}:${SMOKE.test.webPort}`;

/** The hosts a sitemap names besides the site's own: the three vocabularies it is written in. */
const VOCABULARIES = ['www.google.com', 'www.sitemaps.org', 'www.w3.org'];

/** The photographs a sitemap names for one page, by their addresses. */
const photographsOf = (sitemap: string, pageAddress: string): string[] => {
  const entry =
    sitemap.split('</url>').find((url) => url.includes(`<loc>${pageAddress}</loc>`)) ?? '';
  return [...entry.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((match) => match[1] ?? '');
};

/** The text of an address, as a crawler would fetch it. */
async function fetchText(
  page: Page,
  url: string,
): Promise<{ status: number; type: string; body: string }> {
  const response = await page.goto(url);
  if (response === null) throw new Error(`No response from ${url}`);
  return {
    status: response.status(),
    type: response.headers()['content-type'] ?? '',
    body: await response.text(),
  };
}

/**
 * Shows a fetched file as text in the page, for a screenshot a person can read.
 * (A browser's own view of a raw text or XML file does not take a full-page screenshot.)
 */
async function showText(page: Page, title: string, body: string): Promise<void> {
  const escaped = body.replace(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`);
  await page.goto('about:blank');
  await page.setContent(
    `<body style="margin:2rem;font:15px/1.6 ui-monospace,Consolas,monospace"><h1 style="font:600 18px system-ui">${title}</h1><pre style="white-space:pre-wrap">${escaped}</pre></body>`,
  );
}

/** Every host name that appears in a text. */
const hostsIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/https?:\/\/([^/"<\s:]+)/g)].map((match) => match[1] ?? '')),
];

const structuredData = async (page: Page): Promise<Record<string, unknown>[]> => {
  const json = await page.locator('script[type="application/ld+json"]').textContent();
  return (JSON.parse(json ?? '{}') as { '@graph': Record<string, unknown>[] })['@graph'];
};

test.describe('site seo', () => {
  test('robots.txt and the sitemap of a site name its own host and no other', async ({
    page,
  }, testInfo) => {
    for (const studio of [A, B]) {
      const robots = await fetchText(page, siteUrl(studio.host, '/robots.txt'));
      expect(robots.status).toBe(200);
      expect(robots.type).toContain('text/plain');
      expect(hostsIn(robots.body)).toEqual([studio.host]);
      expect(robots.body).toContain(`Sitemap: ${originOf(studio.host)}/sitemap.xml`);
      // This is the test environment, not production: every crawler is told to stay out.
      expect(robots.body).toContain('User-agent: *\nDisallow: /\n');
    }
    const robotsOfA = await fetchText(page, siteUrl(A.host, '/robots.txt'));
    await showText(page, `${A.host}/robots.txt`, robotsOfA.body);
    await shot(page, testInfo, 'site-seo-01-robots');

    const sitemap = await fetchText(page, siteUrl(A.host, '/sitemap.xml'));
    expect(sitemap.status).toBe(200);
    expect(sitemap.type).toContain('application/xml');
    expect(hostsIn(sitemap.body).sort()).toEqual([A.host, ...VOCABULARIES]);
    const listed = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    const expected = demoSites.a.pages
      .map((demo) => `${originOf(A.host)}${demo.path === '/' ? '/' : demo.path}`)
      .sort();
    expect([...listed].sort()).toEqual(expected);
    await showText(page, `${A.host}/sitemap.xml`, sitemap.body);
    await shot(page, testInfo, 'site-seo-02-sitemap');

    // The other studio's sitemap is its own, too.
    const other = await fetchText(page, siteUrl(B.host, '/sitemap.xml'));
    expect(hostsIn(other.body).sort()).toEqual([B.host, ...VOCABULARIES]);
    expect(other.body).not.toContain('atelier');

    // The app's own host is closed to crawlers and has no sitemap of studio pages.
    const app = await page.request.get(`${SMOKE_BASE_URL}/robots.txt`);
    expect(await app.text()).toMatch(/User-Agent: \*\s+Disallow: \//i);
    expect(await app.text()).not.toMatch(/sitemap/i);
  });

  test('a sitemap pairs the languages of a page only when both are live', async ({ page }) => {
    const { body } = await fetchText(page, siteUrl(A.host, '/sitemap.xml'));
    const entry = (path: string): string =>
      body.split('</url>').find((url) => url.includes(`<loc>${originOf(A.host)}${path}</loc>`)) ??
      '';

    for (const path of ['/preise', '/en/prices']) {
      expect(entry(path), path).toContain(`hreflang="de" href="${originOf(A.host)}/preise"`);
      expect(entry(path), path).toContain(`hreflang="en" href="${originOf(A.host)}/en/prices"`);
    }
    // The contact page was never translated.
    expect(entry('/kontakt')).toContain('<lastmod>');
    expect(entry('/kontakt')).not.toContain('hreflang');
  });

  test('the sitemap names a photograph once its page is live, where the page itself shows it', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const home = siteUrl(site.host, '/');
    const visitor = await (await browser.newContext()).newPage();
    const named = async (): Promise<string[]> =>
      photographsOf((await fetchText(visitor, siteUrl(site.host, '/sitemap.xml'))).body, home);

    await openPhotographs(page, studio.slug);
    await upload(page, [
      { name: 'quay.jpg', mimeType: 'image/jpeg', buffer: await cameraJpeg(1800, 1200) },
    ]);
    await describe(page, 'quay.jpg', 'The quay at first light');
    // In the library, and then on a page that is being written: public nowhere yet.
    expect(await named()).toEqual([]);
    await editPage(page, studio.slug, 'Home');
    await page.getByRole('button', { name: /^Opening/ }).click();
    await section(page, /^Opening/)
      .getByRole('button', { name: 'Choose another' })
      .click();
    await page
      .getByRole('dialog', { name: 'Choose from your photographs' })
      .getByRole('button', { name: 'The quay at first light' })
      .click();
    await saved(page);
    expect(await named()).toEqual([]);

    await publishFromEditor(page);

    // Live: the sitemap names the photograph under its page, by an address that is a picture.
    const [address, ...more] = await named();
    expect(more).toEqual([]);
    if (address === undefined) throw new Error('The sitemap names no photograph.');
    expect(address.startsWith(`${testStore.mediaUrl}/`)).toBe(true);
    const answer = await visitor.request.get(address);
    expect(answer.status()).toBe(200);
    expect(answer.headers()['content-type']).toBe('image/webp');

    // The page offers that very address, next to the words that say what the photograph shows.
    await visitor.goto(home);
    const picture = visitor.getByRole('img', { name: 'The quay at first light' });
    await expect(picture).toBeVisible();
    const offered = await picture.evaluate((image) =>
      [...(image.closest('picture')?.querySelectorAll('source') ?? [])]
        .map((source) => source.srcset)
        .join(', '),
    );
    expect(offered).toContain(address);

    const sitemap = await fetchText(visitor, siteUrl(site.host, '/sitemap.xml'));
    await showText(visitor, `${site.host}/sitemap.xml`, sitemap.body);
    await shot(visitor, testInfo, 'site-seo-04-photographs-in-the-sitemap');
    await visitor.context().close();
  });

  test('a page tells search engines who it is, from data alone', async ({ page }, testInfo) => {
    await page.goto(siteUrl(A.host, '/preise'));
    const origin = originOf(A.host);

    await expect(page).toHaveTitle('Preise · Atelier Nord (demo)');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'Was ein Shooting bei Atelier Nord kostet. Beispielpreise eines erfundenen Studios.',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/preise`);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      `${origin}/preise`,
    );
    await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
      'content',
      'Atelier Nord (demo)',
    );
    // Only a production site may be indexed.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

    // hreflang names the real pair, each way.
    const languages = page.locator('link[rel="alternate"][hreflang]');
    await expect(languages).toHaveCount(2);
    await expect(page.locator('link[hreflang="de"]')).toHaveAttribute('href', `${origin}/preise`);
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
      'href',
      `${origin}/en/prices`,
    );

    const graph = await structuredData(page);
    const types = graph.map((node) => node['@type']);
    expect(types.slice(0, 3)).toEqual(['WebPage', 'BreadcrumbList', 'FAQPage']);
    // The questions marked up are the questions on the page, word for word.
    const faq = graph.find((node) => node['@type'] === 'FAQPage') as {
      mainEntity: { name: string }[];
    };
    const visible = await page.locator('[data-block="faq"] summary h3').allTextContents();
    expect(faq.mainEntity.map((question) => question.name)).toEqual(visible);
    // A price is stated only where the studio stated one, as an exact decimal.
    const services = graph.filter((node) => node['@type'] === 'Service');
    expect(services.map((service) => [service.name, service.offers])).toEqual([
      ['Familienshooting', { '@type': 'Offer', price: '290.00', priceCurrency: 'EUR' }],
      ['Neugeborenen-Shooting', { '@type': 'Offer', price: '340.00', priceCurrency: 'EUR' }],
      ['Business-Porträt', { '@type': 'AggregateOffer', lowPrice: '190.00', priceCurrency: 'EUR' }],
      [
        'Babybauch-Shooting',
        { '@type': 'AggregateOffer', lowPrice: '240.00', priceCurrency: 'EUR' },
      ],
      ['Babybauch und Neugeborenes als Serie', undefined],
    ]);
    await shot(page, testInfo, 'site-seo-03-price-page');

    // A page without a translation names no other language.
    await page.goto(siteUrl(A.host, '/kontakt'));
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${origin}/kontakt`,
    );

    // The homepage introduces the site and the studio, and shows reviews without marking up a rating.
    await page.goto(siteUrl(A.host));
    await expect(page).toHaveTitle(
      'Atelier Nord (Demo) – Fotostudio für Familien, Paare und Business',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/`);
    const home = await structuredData(page);
    expect(home.map((node) => node['@type'])).toEqual(['WebPage', 'WebSite', 'Organization']);
    await expect(page.getByRole('img', { name: '5 von 5 Sternen' }).first()).toBeVisible();
    expect(JSON.stringify(home)).not.toMatch(/Review|Rating/);
  });

  test('every page has one address: other spellings lead to it with one 301', async ({ page }) => {
    // A slash at the end, upper case, or both: one step to the one spelling (ADR 0038).
    for (const spelling of ['/preise/', '/PREISE', '/Preise/']) {
      const answer = await page.goto(siteUrl(A.host, spelling));
      expect(answer?.url(), spelling).toBe(siteUrl(A.host, '/preise'));
      const first = answer?.request().redirectedFrom();
      expect(first?.url(), spelling).toBe(siteUrl(A.host, spelling));
      expect(first?.redirectedFrom(), spelling).toBeNull();
      expect((await first?.response())?.status(), spelling).toBe(301);
    }
    // The one spelling is answered where it is, and its content is served at no other address.
    const one = await page.goto(siteUrl(A.host, '/preise'));
    expect(one?.status()).toBe(200);
    expect(one?.request().redirectedFrom()).toBeNull();

    // A query string does not make a second page: the canonical address stays the same.
    expect((await page.goto(siteUrl(A.host, '/preise?utm_source=newsletter')))?.status()).toBe(200);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${originOf(A.host)}/preise`,
    );
  });

  test('a studio’s second host sends everything to its main host', async ({ page }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const second = `www-${studio.slug}.localhost`;
    await addSecondHost(site.studioId, second);

    const landed = await page.goto(siteUrl(second, '/'));
    expect(landed?.url()).toBe(siteUrl(site.host, '/'));
    expect((await landed?.request().redirectedFrom()?.response())?.status()).toBe(308);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      siteUrl(site.host, '/'),
    );

    // Its robots.txt and sitemap live on the main host as well.
    for (const file of ['/robots.txt', '/sitemap.xml']) {
      const response = await page.goto(siteUrl(second, file));
      expect(response?.url(), file).toBe(siteUrl(site.host, file));
      expect(await response?.text(), file).not.toContain(second);
    }
  });
});
