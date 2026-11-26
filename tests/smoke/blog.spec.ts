import { demoStudios } from '@studio/db/local';
import { expect, test } from '@playwright/test';
import { violationsOn } from './support/a11y.ts';
import { addSection, newPage, publishFromEditor, saved, section } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { blocksOn, seedSite, siteUrl } from './support/site.ts';

test.describe('blog', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a blog post is written in the same editor and drawn by the same renderer', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });

    // A post sits under the blog, by the address its name suggests.
    const address = await newPage(page, studio.slug, 'post', 'Why we photograph at dusk');
    expect(address).toBe('/blog/why-we-photograph-at-dusk');

    await addSection(page, 'rich-text');
    await section(page, /^Text/).getByRole('textbox', { name: 'Text' }).click();
    await page.keyboard.type('The light is low, the day is done, and nobody is in a hurry.');
    await saved(page);
    await shot(page, testInfo, 'blog-01-a-post-in-the-editor');

    await publishFromEditor(page);

    const visitor = await (await browser.newContext()).newPage();
    const answer = await visitor.goto(siteUrl(site.host, address));
    expect(answer?.status()).toBe(200);
    // The same renderer as every page: a text block, under the post's name as the heading.
    expect(await blocksOn(visitor)).toEqual(['rich-text']);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(
      'Why we photograph at dusk',
    );
    await expect(visitor.getByText('nobody is in a hurry')).toBeVisible();
    // A post stands in no menu. The site's menu is there to lead on.
    const menu = visitor.getByRole('navigation', { name: 'Menu' });
    await expect(menu.getByRole('link', { name: site.work.title })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Why we photograph at dusk' })).toHaveCount(0);
    // Under its title, the day it went public: today, as the studio counts days.
    const day = visitor.locator('main time');
    await expect(day).toHaveText(/^(Published on|Veröffentlicht am) /);
    expect(await day.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // For search engines it is an article by the studio, from that day.
    const graph = (
      JSON.parse(
        (await visitor.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
      ) as { '@graph': Record<string, unknown>[] }
    )['@graph'];
    expect(graph.find((node) => node['@type'] === 'BlogPosting')).toMatchObject({
      headline: 'Why we photograph at dusk',
      datePublished: await day.getAttribute('datetime'),
      url: siteUrl(site.host, address),
    });
    await shot(visitor, testInfo, 'blog-02-the-post-is-live');

    // On a phone: the same post, nothing sideways.
    const pocket = await (
      await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
    ).newPage();
    await pocket.goto(siteUrl(site.host, address));
    await expect(pocket.getByRole('heading', { level: 1 })).toHaveText('Why we photograph at dusk');
    expect(await pocket.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    expect(await violationsOn(pocket)).toEqual([]);
    await shot(pocket, testInfo, 'blog-03-on-a-phone');
    await pocket.context().close();

    await page.goto(`/studio/${studio.slug}/setup/website`);
    await expect(page.getByRole('row', { name: /Why we photograph at dusk/ })).toContainText(
      'Blog post',
    );
    await visitor.context().close();
  });

  test('a list of posts shows the site’s posts, each leading to its post @public', async ({
    page,
  }, testInfo) => {
    const journal = siteUrl(demoStudios.b.host, '/journal');
    await page.goto(journal);
    const list = page.locator('[data-block="posts"]');
    const titles = list.getByRole('heading', { level: 3 });
    await expect(titles).toHaveText(['Yes, bring the dog', 'Your first session, step by step']);
    // Each says its day; a post the studio described says what it is about.
    await expect(list.locator('time')).toHaveCount(2);
    await expect(list.getByText('Dogs are welcome in the studio.', { exact: false })).toBeVisible();
    expect(await violationsOn(page)).toEqual([]);
    await shot(page, testInfo, 'blog-04-a-list-of-posts');

    await titles.first().getByRole('link').click();
    await expect(page).toHaveURL(siteUrl(demoStudios.b.host, '/journal/yes-bring-the-dog'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Yes, bring the dog');
    await expect(page.locator('main time').first()).toHaveText(/^Published on /);
    await shot(page, testInfo, 'blog-05-a-post-from-the-list');
  });
});
