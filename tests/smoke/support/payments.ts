/**
 * The steps of the money path (ADR 0051), as an owner and a client take them
 * in the browser, against the stand-in for Stripe on `stripe.localhost`: no
 * test ever reaches Stripe. Shared by `payments.spec.ts` and `refunds.spec.ts`.
 */
import { expect, type Page } from '@playwright/test';
import { FIXTURE, openIssue } from './invoicing.ts';
import { SMOKE } from './ports.ts';

export const STAND_IN = `http://stripe.localhost:${String(SMOKE.fixturesPort)}`;
export const PAYING_CARD = '4242 4242 4242 4242';
export const DECLINED_CARD = '4000 0000 0000 9995';

/** The owner connects the studio's Stripe account and finishes onboarding at the stand-in. */
export async function connectStripe(page: Page, slug: string): Promise<void> {
  await page.goto(`/studio/${slug}/invoices/payments`);
  await expect(page.getByRole('status').filter({ hasText: 'Not connected yet.' })).toBeVisible();
  await page.getByRole('link', { name: 'Connect Stripe' }).click();
  await expect(page).toHaveURL(new RegExp(`^${STAND_IN}/onboarding/acct_`));
  await page.getByRole('button', { name: 'Agree and submit' }).click();
  // Back on the payments page, which reloads itself while the jobs app asks the stand-in again.
  await expect(page).toHaveURL(new RegExp(`/studio/${slug}/invoices/payments\\?back=\\d+$`));
  await expect(
    page.getByRole('status').filter({ hasText: 'Connected. Clients can pay by card.' }),
  ).toBeVisible({ timeout: 30_000 });
}

/** From the calendar, the seeded session becomes an invoice, issued; its number comes back. */
export async function issueFromBooking(page: Page, slug: string, day: string): Promise<string> {
  await page.goto(`/studio/${slug}/calendar?week=${day}`);
  await page
    .getByRole('listitem')
    .filter({ hasText: `Portrait session: ${FIXTURE.client}` })
    .getByRole('button', { name: 'Invoice it' })
    .click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  await page.getByLabel('Language of the document').selectOption('en');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const confirm = await openIssue(page, 'Issue invoice');
  const number = (await confirm.getByText(/^\d{4}-\d{4}$/).innerText()).trim();
  await confirm.getByRole('button', { name: 'Approve & issue' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(number);
  return number;
}

/** The owner sends the issued invoice on screen to its client, approving the proposal. */
export async function sendToClient(page: Page, client: string): Promise<void> {
  await page.getByRole('button', { name: 'Send to the client' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(client);
  await confirm.getByRole('button', { name: 'Approve & send' }).click();
  await expect(page.getByText('The invoice is on its way.')).toBeVisible();
}

/** The client pays on the stand-in's card page with `card`. */
export async function payWith(visitor: Page, card: string): Promise<void> {
  await expect(visitor).toHaveURL(new RegExp(`^${STAND_IN}/pay/cs_test_`));
  await visitor.getByLabel('Card number').fill(card);
  await visitor.getByLabel('Expiry').fill('12 / 30');
  await visitor.getByLabel('CVC').fill('123');
  await visitor.getByRole('button', { name: /^Pay / }).click();
}

export interface StandInEvent {
  id: string;
  type: string;
  /** The session or refund it is about. */
  objectId: string;
  delivered: boolean;
}

/** What the stand-in sent to the jobs app, read on its own page. */
export async function standInEvents(page: Page): Promise<StandInEvent[]> {
  await page.goto(`${STAND_IN}/_stand-in/events`);
  return JSON.parse(await page.locator('body').innerText()) as StandInEvent[];
}

/** Sends one event again, as Stripe does when it is not sure it arrived. */
export async function resend(page: Page, eventId: string): Promise<boolean> {
  await page.goto(`${STAND_IN}/_stand-in/events`);
  return page.evaluate(async (id) => {
    const answer = await fetch(`/_stand-in/events/${id}/resend`, { method: 'POST' });
    return ((await answer.json()) as { delivered: boolean }).delivered;
  }, eventId);
}
