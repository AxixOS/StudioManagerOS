/**
 * Studio email as people use it (ADR 0059): a template and a sequence made in
 * the admin, a booking on the site, and a reply as the inbound provider posts
 * it to the jobs app, signed with the local secret as Resend signs (Svix).
 */
import { randomBytes } from 'node:crypto';
import { localDev } from '@studio/config/env';
import { signInbound } from '@studio/core/messages';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { likeAPerson } from './assistant.ts';
import { MAILPIT_URL, SMOKE } from './ports.ts';
import { siteUrl, type SeededSite } from './site.ts';

export async function makeTemplate(
  page: Page,
  slug: string,
  template: { name: string; kind: 'service' | 'marketing'; subject: string; body: string },
): Promise<void> {
  await page.goto(`/studio/${slug}/messages/templates/new`);
  await page.getByLabel('Name').fill(template.name);
  await page.getByLabel('Kind').selectOption(template.kind);
  await page.getByLabel('Subject').fill(template.subject);
  await page.getByLabel('Text').fill(template.body);
  await page.getByRole('button', { name: 'Save the template' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(template.name);
}

/** A sequence after a booking, with one step per template, then switched on by the owner. */
export async function makeSequence(
  page: Page,
  slug: string,
  sequence: { name: string; steps: { template: string; minutes: number }[] },
): Promise<void> {
  await page.goto(`/studio/${slug}/messages/sequences/new`);
  await page.getByLabel('Name').fill(sequence.name);
  for (const [index, step] of sequence.steps.entries()) {
    if (index > 0) await page.getByRole('button', { name: 'Add a step' }).click();
    const number = String(index + 1);
    await page.getByLabel(`Step ${number}: template`).selectOption({ label: step.template });
    await page.locator(`#step-${String(index)}-amount`).fill(String(step.minutes));
    await page.locator(`#step-${String(index)}-unit`).selectOption('minutes');
  }
  await page.getByRole('button', { name: 'Save the sequence' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(sequence.name);
  await expect(page.getByText('Off: nothing goes out.')).toBeVisible();
}

/** A visitor books the third free day on the site; answers when the booking was made. */
export async function bookOnSite(
  browser: Browser,
  site: SeededSite,
  person: { name: string; email: string },
): Promise<number> {
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(siteUrl(site.host, site.book.path));
  const block = visitor.locator('[data-block="booking"]');
  await block.getByRole('link', { name: /Portrait session/ }).click();
  await visitor
    .getByRole('navigation', { name: 'Days with free times' })
    .getByRole('link')
    .nth(3)
    .click();
  const loadedAt = Date.now();
  const times = block.locator('label').filter({ has: visitor.locator('input[type="radio"]') });
  await times.nth(1).click();
  await block.getByLabel('Name').fill(person.name);
  await block.getByLabel('Email').fill(person.email);
  await likeAPerson(visitor, loadedAt);
  await block.getByRole('button', { name: 'Book' }).click();
  await expect(visitor.getByRole('status')).toHaveText(site.book.thanks);
  const bookedAt = Date.now();
  await visitor.context().close();
  return bookedAt;
}

/** When Mailpit received a message, and where a reply to it goes. */
export async function deliveryOf(
  request: APIRequestContext,
  id: string,
): Promise<{ receivedAt: number; replyTo: string | null }> {
  const message = (await (await request.get(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as {
    Date: string;
    ReplyTo?: { Address: string }[];
  };
  return {
    receivedAt: new Date(message.Date).getTime(),
    replyTo: message.ReplyTo?.[0]?.Address ?? null,
  };
}

/** A client's email as the inbound provider posts it to the jobs app, signed as Resend signs. */
export async function postInbound(
  request: APIRequestContext,
  email: { from: string; to: string; subject: string; text: string },
): Promise<{ status: number; filed: string | undefined }> {
  const body = JSON.stringify({
    type: 'email.received',
    created_at: new Date().toISOString(),
    data: {
      email_id: `email_${randomBytes(8).toString('hex')}`,
      from: email.from,
      to: [email.to],
      subject: email.subject,
      text: email.text,
    },
  });
  const id = `msg_${randomBytes(8).toString('hex')}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const response = await request.post(
    `http://127.0.0.1:${String(SMOKE.test.jobsPort)}/webhooks/inbound`,
    {
      headers: {
        'content-type': 'application/json',
        'webhook-id': id,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': signInbound(localDev.inbound.webhookSecret, id, timestamp, body),
      },
      data: body,
    },
  );
  const answer = (await response.json()) as { filed?: string };
  return { status: response.status(), filed: answer.filed };
}
