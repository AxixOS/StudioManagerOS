/**
 * Asking the assistant in the admin, as a person does (ADR 0056). The jobs app
 * answers with the stand-in model: no test ever calls a real one.
 */
import { expect, type Locator, type Page } from '@playwright/test';

/** Asks in a new conversation, and lands on it. */
export async function ask(page: Page, slug: string, question: string): Promise<void> {
  await page.goto(`/studio/${slug}/assistant`);
  await page.getByLabel('Your question').fill(question);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page).toHaveURL(/\/assistant\?c=[0-9a-f-]{36}$/);
}

/** Waits until the jobs app has answered: the page stops saying it is working. */
export async function answered(page: Page): Promise<void> {
  await expect(
    page.getByRole('status').filter({ hasText: 'The assistant is working on it.' }),
  ).toHaveCount(0, { timeout: 60_000 });
}

/** The conversation as a list of what was said. */
export const conversation = (page: Page): Locator =>
  page.getByRole('list', { name: 'The conversation' });

/** A card of something the assistant proposed, by what it is. */
export const card = (page: Page, what: string): Locator =>
  page.getByRole('region', { name: `Proposal: ${what}` });

/** Waits a person's few seconds before handing in a form, as the spam rules expect. */
export async function likeAPerson(visitor: Page, loadedAt: number): Promise<void> {
  const waited = Date.now() - loadedAt;
  if (waited < 3_000) await visitor.waitForTimeout(3_000 - waited);
}
