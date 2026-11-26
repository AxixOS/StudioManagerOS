/**
 * Steps that several smoke tests share, done the way a person does them:
 * through the screen and the mailbox. Each test invents its own people and its
 * own studio, so the tests can run side by side (ADR 0016).
 */
import { randomUUID } from 'node:crypto';
import { product } from '@studio/config/product';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { waitForEmail, type CaughtEmail } from './mailbox.ts';

/** A short tag that is unique to this test run, for addresses and studio names. */
export function unique(testInfo: TestInfo): string {
  return `${testInfo.project.name.slice(0, 1)}${randomUUID().slice(0, 8)}`;
}

/** An invented address on the reserved `.example` domain: it can never reach anyone. */
export const address = (name: string, tag: string): string => `${name}-${tag}@smoke.example`;

/** Asks for a sign-in link and stops on "Check your inbox". */
export async function requestSignInLink(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
}

/** Signs in the way a person does: ask for a link, find it in the mailbox, follow it. */
export async function signInByLink(page: Page, email: string): Promise<CaughtEmail> {
  await page.goto('/sign-in');
  await requestSignInLink(page, email);
  const mail = await waitForEmail(page.request, email, `Sign in to ${product.name}`);
  await page.goto(mail.link);
  return mail;
}

export interface NewStudio {
  name: string;
  slug: string;
}

/** Fills the "Create your studio" form a new account lands on. */
export async function createStudio(
  page: Page,
  tag: string,
  owner = 'Olive Owner',
  currency = 'EUR',
): Promise<NewStudio> {
  const studio = { name: `Studio ${tag}`, slug: `studio-${tag}` };
  await expect(page.getByRole('heading', { name: 'Create your studio' })).toBeVisible();
  await page.getByLabel('Your name').fill(owner);
  await page.getByLabel('Studio name').fill(studio.name);
  // The address follows the name.
  await expect(page.getByLabel('Studio address')).toHaveValue(studio.slug);
  await page.getByLabel('Currency').selectOption(currency);
  await page.getByRole('button', { name: 'Create studio' }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/${studio.slug}$`));
  return studio;
}

/** A brand-new owner in a brand-new studio, signed in on `page`. */
export async function signUpWithStudio(
  page: Page,
  testInfo: TestInfo,
  currency = 'EUR',
): Promise<{ email: string; tag: string; studio: NewStudio }> {
  const tag = unique(testInfo);
  const email = address('owner', tag);
  await signInByLink(page, email);
  const studio = await createStudio(page, tag, 'Olive Owner', currency);
  return { email, tag, studio };
}
