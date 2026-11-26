import { demoPeople, demoStudios } from '@studio/db/local';
import { expect, test, type Page } from '@playwright/test';
import { signInByLink, signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';

/** Opens an address and returns what an outsider can learn from it. */
async function visit(page: Page, path: string): Promise<{ status: number; heading: string }> {
  const response = await page.goto(path);
  return {
    status: response?.status() ?? 0,
    heading: (await page.getByRole('heading', { level: 1 }).textContent()) ?? '',
  };
}

test.describe('tenancy', () => {
  test("another studio's owner gets a 404 on a studio's pages", async ({ page }, testInfo) => {
    const { studio } = await signUpWithStudio(page, testInfo);
    await page.goto(`/studio/${studio.slug}/setup/team`);
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await shot(page, testInfo, 'tenancy-01-own-studio');

    // The demo studio exists, and this owner is not a member of it.
    const other = demoStudios.a.slug;
    const missing = await visit(page, '/studio/a-studio-that-does-not-exist');
    expect(missing).toEqual({ status: 404, heading: "This page doesn't exist" });

    for (const path of ['', '/setup/profile', '/setup/team', '/setup/sandbox']) {
      // Exactly what a studio that does not exist answers: the address reveals nothing.
      expect(await visit(page, `/studio/${other}${path}`), path).toEqual(missing);
    }
    await expect(page.getByText(demoStudios.a.name)).toHaveCount(0);
    await shot(page, testInfo, 'tenancy-02-other-studio-not-found');
  });

  test('a member sees their own studio and nobody else’s', async ({ page, browser }, testInfo) => {
    // A new studio, created in a second browser by somebody else.
    const outsider = await browser.newContext();
    const { studio: theirs } = await signUpWithStudio(await outsider.newPage(), testInfo);
    await outsider.close();

    // The seeded owner of the demo studio signs in.
    await signInByLink(page, demoPeople.ownerA.email);
    await expect(page).toHaveURL(new RegExp(`/studio/${demoStudios.a.slug}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: `Welcome to ${demoStudios.a.name}` }),
    ).toBeVisible();

    await page.goto(`/studio/${demoStudios.a.slug}/setup/team`);
    const members = page.getByRole('region', { name: 'Members' });
    await expect(members.getByText(demoPeople.ownerA.email)).toBeVisible();
    await expect(members.getByText(demoPeople.staffA.email)).toBeVisible();
    // Nobody from another studio is listed.
    await expect(page.getByText(demoPeople.ownerB.email)).toHaveCount(0);
    await shot(page, testInfo, 'tenancy-03-demo-studio-team');

    expect((await visit(page, `/studio/${theirs.slug}`)).status).toBe(404);
    expect((await visit(page, `/studio/${demoStudios.b.slug}/setup/team`)).status).toBe(404);
  });
});
