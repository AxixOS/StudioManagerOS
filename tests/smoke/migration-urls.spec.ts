/**
 * The acceptance test of the move (ADR 0062): every address of the old site
 * that must survive answers on the moved site at the same path, as itself,
 * with a title and heading of its own and at least 90% of the words the old
 * page carried. The check is the old system's own verifier; the words of a
 * form's choice lists are left out on both sides (Matt, 25 Nov 2026).
 *
 * The fixed pages are the committed content pack; the blog posts come from the
 * invented old database at the old addresses. Reviews are invented stand-ins of
 * the same size: the suite never sees the pack's private part.
 */
import { expect, test } from '@playwright/test';
import { checkInventory, mustSurvive } from '@studio/core/migration';
import {
  giveLegalProfile,
  inventory,
  moveStudio,
  oldPosts,
  oldSelectWords,
  packRedirects,
  publishMovedSite,
} from './support/migration.ts';
import { shot } from './support/screens.ts';
import { hostOf, siteUrl } from './support/site.ts';

test('every page that must survive answers as itself on the moved site', async ({
  page,
}, testInfo) => {
  test.setTimeout(10 * 60_000);
  const { slug, email } = await moveStudio(page, testInfo);
  // The legal facts the owner gives before the cut-over: with them, the site loads its analytics
  // only after consent, as the old site did.
  await giveLegalProfile(email, slug);
  await publishMovedSite(page, slug);

  const host = hostOf(slug);
  const result = await checkInventory(
    inventory(),
    async (path) => {
      const response = await page.request.get(siteUrl(host, path), { maxRedirects: 5 });
      return { html: await response.text(), status: response.status(), finalUrl: response.url() };
    },
    oldSelectWords(),
  );
  expect(result.checked).toBe(mustSurvive(inventory()).length);
  expect(result.failures).toEqual([]);

  // Three of them as a visitor sees them: the homepage, a blog post, a voucher page the old
  // product's own move had sent elsewhere.
  await page.goto(siteUrl(host, '/'));
  await shot(page, testInfo, 'migration-urls-01-home');
  const post = oldPosts()[0];
  if (post !== undefined) {
    await page.goto(siteUrl(host, `/blog/${post.slug}`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, testInfo, 'migration-urls-02-post');
  }
  // A page of the old site as it was addressed, with its slash: one spelling here.
  const fixed = mustSurvive(inventory()).find(
    (entry) => entry.path.length > 1 && !entry.path.startsWith('/blog/'),
  );
  if (fixed !== undefined) {
    await page.goto(siteUrl(host, fixed.path));
    await expect(page).toHaveURL(siteUrl(host, fixed.path.replace(/\/$/, '')));
    await shot(page, testInfo, 'migration-urls-03-old-address');
  }

  // The old site's other addresses, pasted in once the site is public: each leads on with one 301.
  const redirects = packRedirects();
  const count = redirects.split('\n').filter((line) => line.trim() !== '').length;
  await page.goto(`/studio/${slug}/setup/website/redirects`);
  await page.getByLabel('Old address, then the page').fill(redirects);
  await page
    .getByRole('region', { name: 'Bring over a list' })
    .getByRole('button', { name: 'Continue' })
    .click();
  const confirm = page.getByRole('alertdialog', { name: 'Bring over this list?' });
  await expect(confirm).toContainText(
    new RegExp(`Addresses that will lead to a page\\s*${String(count)}`),
  );
  await shot(page, testInfo, 'migration-urls-04-old-addresses');
  await confirm.getByRole('button', { name: 'Approve & redirect' }).click();
  await expect(page.getByText(`${String(count)} addresses lead to their pages now.`)).toBeVisible();
  const [from, to] = (redirects.split('\n')[0] ?? '').trim().split(/\s+/);
  const moved = await page.request.get(siteUrl(host, from ?? '/'), { maxRedirects: 0 });
  expect(moved.status()).toBe(301);
  expect(moved.headers().location).toContain(to ?? '/');
});
