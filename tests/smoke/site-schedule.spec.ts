import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpWithStudio } from './support/flows.ts';
import { shot } from './support/screens.ts';
import { seedSite, siteUrl } from './support/site.ts';

/** A moment as a person types it on a clock in `timeZone`: `2026-11-20T09:00:30`. */
const wallClock = (instant: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
    .format(instant)
    .replace(' ', 'T');

/** Opens "Publish later" for a page, and answers the dialog and the studio's time zone it names. */
async function planFor(page: Page, title: string): Promise<{ dialog: Locator; timeZone: string }> {
  await page
    .getByRole('row', { name: new RegExp(title) })
    .getByRole('button', { name: `Plan when ${title} goes live` })
    .click();
  const dialog = page.getByRole('dialog', { name: `Publish “${title}” later` });
  // The hint names the clock the moment is typed on.
  const hint = await dialog.getByText(/^Day and time on the studio’s clock/).innerText();
  const timeZone = /\(([^)]+)\)/.exec(hint)?.[1];
  if (timeZone === undefined) throw new Error(`The hint names no time zone: ${hint}`);
  return { dialog, timeZone };
}

test.describe('site schedule', () => {
  test('a page planned for later goes live by itself at its moment, and a plan can be called off', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { email, studio } = await signUpWithStudio(page, testInfo);
    const site = await seedSite(email, studio.slug);
    const prices = siteUrl(site.host, site.prices.path);
    const visitor = await (await browser.newContext()).newPage();
    await page.goto(`/studio/${studio.slug}/setup/website`);
    const row = page.getByRole('row', { name: /Prices/ });

    // A plan for tomorrow morning, called off again. Calling off needs no approval.
    let plan = await planFor(page, 'Prices');
    const tomorrow = wallClock(new Date(Date.now() + 86_400_000), plan.timeZone);
    await plan.dialog.getByLabel('Goes live on').fill(`${tomorrow.slice(0, 10)}T09:00:00`);
    await plan.dialog.getByRole('button', { name: 'Continue' }).click();
    let confirm = page.getByRole('alertdialog', { name: 'Publish this page later?' });
    await expect(confirm).toContainText('Prices');
    await shot(page, testInfo, 'site-schedule-01-what-would-happen');
    await confirm.getByRole('button', { name: 'Approve for later' }).click();
    await expect(row.getByText(/^Goes live /)).toBeVisible();
    await shot(page, testInfo, 'site-schedule-02-planned');

    await row.getByRole('button', { name: 'Call off the planned publication of Prices' }).click();
    await page
      .getByRole('alertdialog', { name: 'Call off this publication?' })
      .getByRole('button', { name: 'Call it off' })
      .click();
    await expect(page.getByText('Called off. Prices stays as it is.')).toBeVisible();
    await expect(row.getByText(/^Goes live /)).toHaveCount(0);

    // A moment that has passed is refused, and what was typed stays.
    plan = await planFor(page, 'Prices');
    const past = wallClock(new Date(Date.now() - 3_600_000), plan.timeZone);
    await plan.dialog.getByLabel('Goes live on').fill(past);
    await plan.dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(plan.dialog.getByText('That moment has passed.', { exact: false })).toBeVisible();
    // As the browser writes it back: a time on the full minute loses its ":00" (once in 60 runs).
    await expect(plan.dialog.getByLabel('Goes live on')).toHaveValue(past.replace(/:00$/, ''));

    // Forty seconds ahead: nothing is public until then, and nobody has to be there.
    const moment = new Date(Date.now() + 40_000);
    await plan.dialog.getByLabel('Goes live on').fill(wallClock(moment, plan.timeZone));
    await plan.dialog.getByRole('button', { name: 'Continue' }).click();
    confirm = page.getByRole('alertdialog', { name: 'Publish this page later?' });
    await confirm.getByRole('button', { name: 'Approve for later' }).click();
    await expect(row.getByText(/^Goes live /)).toBeVisible();
    expect((await visitor.goto(prices))?.status()).toBe(404);

    await expect
      .poll(async () => (await visitor.goto(prices))?.status(), {
        timeout: 120_000,
        intervals: [2_000],
      })
      .toBe(200);
    // Not before its moment: the second that was typed, which drops the milliseconds.
    expect(Date.now()).toBeGreaterThanOrEqual(Math.floor(moment.getTime() / 1000) * 1000);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Prices');
    await shot(visitor, testInfo, 'site-schedule-03-live-by-itself');

    await page.reload();
    await expect(row).toContainText('Live');
    await expect(row.getByText(/^Goes live /)).toHaveCount(0);
    await shot(page, testInfo, 'site-schedule-04-listed-as-live');
    await visitor.context().close();
  });
});
