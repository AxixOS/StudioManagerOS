import { expect, test, type Page } from '@playwright/test';
import { askFor } from './support/editor.ts';
import { signUpWithStudio } from './support/flows.ts';
import { SMOKE_BASE_URL } from './support/ports.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

async function openRedirects(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/setup/website`);
  await page.getByRole('link', { name: 'Moved addresses' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Moved addresses' })).toBeVisible();
}

const leading = (page: Page) =>
  page.getByRole('region', { name: 'Addresses that lead somewhere else' });

test.describe('redirects', () => {
  test.describe.configure({ timeout: 120_000 });

  test('a page that moves leaves its old address leading to the new one, with one 301', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });
    const visitor = await (await browser.newContext()).newPage();

    await page.goto(`/studio/${studio.slug}/setup/website`);
    await page.getByRole('button', { name: 'Give Work another address' }).click();
    const typing = page.getByRole('dialog', { name: 'Another address for “Work”' });
    // Typed the way a person types it. The page gets the one spelling.
    await typing.getByLabel('New address').fill('Portfolio/');
    await typing.getByRole('button', { name: 'Continue' }).click();

    // Moving only asks, and says what becomes of the old address.
    const confirm = page.getByRole('alertdialog', { name: 'Move this page?' });
    await expect(confirm).toContainText('The old address will lead to the new one for good.');
    await expect(confirm).toContainText(`${site.host}/work`);
    await expect(confirm).toContainText(`${site.host}/portfolio`);
    await shot(page, testInfo, 'redirects-01-moving-asks');
    expect(await askFor(visitor, siteUrl(site.host, '/work'))).toMatchObject({
      hops: 0,
      status: 200,
    });

    await confirm.getByRole('button', { name: 'Approve & move' }).click();
    await expect(page.getByText('Work has its new address.')).toBeVisible();

    // The old address answers with a 301, once, and the visitor is on the page.
    const moved = await askFor(visitor, siteUrl(site.host, '/work'));
    expect(moved).toEqual({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/portfolio'),
      status: 200,
    });
    await expect(visitor.getByRole('heading', { name: site.work.heading })).toBeVisible();
    await shot(visitor, testInfo, 'redirects-02-the-old-address-leads-here');

    // In another spelling, and with a campaign's tags: still one step, and the tags go along.
    expect(await askFor(visitor, siteUrl(site.host, '/Work/?utm_source=card'))).toEqual({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/portfolio?utm_source=card'),
      status: 200,
    });
    // The menu leads to the new address itself.
    await visitor.goto(siteUrl(site.host));
    await expect(
      visitor.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Work' }),
    ).toHaveAttribute('href', '/portfolio');

    await openRedirects(page, studio.slug);
    const row = leading(page).getByRole('row', { name: /\/work/ });
    await expect(row).toContainText('/portfolio');
    await expect(row).toContainText('The page moved');
    await shot(page, testInfo, 'redirects-03-listed');
    await visitor.context().close();
  });

  test('the addresses of an old website are brought over as one list, after a person saw what it would do', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });
    const visitor = await (await browser.newContext()).newPage();
    await openRedirects(page, studio.slug);
    const list = page.getByLabel('Old address, then the page');
    const bring = page
      .getByRole('region', { name: 'Bring over a list' })
      .getByRole('button', { name: 'Continue' });

    // A line that cannot be read is named by its number, and nothing is asked yet.
    await list.fill('/galerie.html /work\n/nur-eine-adresse\nhttps://old.example/Kontakt/ -> /');
    await bring.click();
    await expect(page.getByText('One line stands in the way. Nothing was changed.')).toBeVisible();
    await expect(page.getByText('Line 2: it has to hold exactly two addresses.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    // So is a line that leads where no page is public: the price page is still a draft.
    await list.fill('/galerie.html /work\n/preise.php /prices');
    await bring.click();
    await expect(page.getByText('Line 2: no page is public where it leads.')).toBeVisible();
    await shot(page, testInfo, 'redirects-04-a-line-is-named');

    // A clean list is one question, with what it would do counted out.
    await list.fill(
      ['/galerie.html /work', 'https://old.example/Kontakt/ -> /', '/work /'].join('\n'),
    );
    await bring.click();
    const confirm = page.getByRole('alertdialog', { name: 'Bring over this list?' });
    await expect(confirm).toContainText(/Addresses that will lead to a page\s*2/);
    // A page is public at /work: it answers there itself, and that line is left alone.
    await expect(confirm).toContainText(/Left alone: a page is public there\s*1/);
    await expect(confirm).toContainText('/galerie.html → /work');
    await shot(page, testInfo, 'redirects-05-the-list-asks');
    expect((await askFor(visitor, siteUrl(site.host, '/galerie.html'))).status).toBe(404);

    await confirm.getByRole('button', { name: 'Approve & redirect' }).click();
    await expect(page.getByText('2 addresses lead to their pages now.')).toBeVisible();
    await expect(leading(page).getByRole('row')).toHaveCount(3);

    // An old address in the old spelling, as a search engine still has it.
    expect(await askFor(visitor, siteUrl(site.host, '/Galerie.HTML'))).toEqual({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/work'),
      status: 200,
    });
    expect(await askFor(visitor, siteUrl(site.host, '/kontakt/'))).toMatchObject({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/'),
    });
    expect((await askFor(visitor, siteUrl(site.host, '/work'))).hops).toBe(0);

    // Taking one away is an approved step too, and the address is "not found" again.
    await page.getByRole('button', { name: 'Remove the redirect from /galerie.html' }).click();
    await page
      .getByRole('alertdialog', { name: 'Remove this redirect?' })
      .getByRole('button', { name: 'Approve & remove' })
      .click();
    await expect(page.getByText('The redirect is gone.')).toBeVisible();
    expect(await askFor(visitor, siteUrl(site.host, '/galerie.html'))).toMatchObject({
      hops: 0,
      status: 404,
    });
    await visitor.context().close();
  });

  test('one old address is added by hand, and other spellings of a page lead to the one', async ({
    page,
    browser,
  }, testInfo) => {
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug, { gallery: true });
    const visitor = await (await browser.newContext()).newPage();
    await openRedirects(page, studio.slug);
    const add = page.getByRole('region', { name: 'Make one address lead to a page' });

    // Where no page is public, nothing may lead: the visitor would end at "not found".
    await add.getByLabel('Old address', { exact: true }).fill('fotos.html');
    await add.getByLabel('Page it should lead to').fill('/prices');
    await add.getByRole('button', { name: 'Continue' }).click();
    await expect(
      add.getByRole('alert').filter({ hasText: 'No page is public where this should lead.' }),
    ).toBeVisible();

    // The whole old address may be pasted. Only its path counts.
    await add
      .getByLabel('Old address', { exact: true })
      .fill('https://www.old-studio.example/Fotos.html?seite=2');
    await add.getByLabel('Page it should lead to').fill('work');
    await add.getByRole('button', { name: 'Continue' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Make this address lead to the page?' });
    await expect(confirm).toContainText(`${site.host}/fotos.html`);
    await expect(confirm).toContainText(`${site.host}/work`);
    await confirm.getByRole('button', { name: 'Approve & redirect' }).click();
    await expect(page.getByText('The address leads to its page now.')).toBeVisible();
    await shot(page, testInfo, 'redirects-06-added-by-hand');
    expect(await askFor(visitor, siteUrl(site.host, '/fotos.html'))).toMatchObject({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/work'),
    });

    // Without any redirect: another spelling of a page's address leads to the one spelling.
    expect(await askFor(visitor, siteUrl(site.host, '/WORK/'))).toEqual({
      first: 301,
      hops: 1,
      ended: siteUrl(site.host, '/work'),
      status: 200,
    });
    // What is no page and no old address is "not found", where it was asked for.
    expect(await askFor(visitor, siteUrl(site.host, '/nothing.html'))).toMatchObject({
      hops: 0,
      status: 404,
    });
    // The admin keeps its own one spelling, as before.
    expect(await askFor(visitor, `${SMOKE_BASE_URL}/sign-in/`)).toMatchObject({
      first: 308,
      hops: 1,
      status: 200,
    });
    await visitor.context().close();
  });
});
