/**
 * Reads Mailpit, the mail catcher of the smoke stack (ADR 0012). A smoke test
 * does not trust that an email "was sent": it waits until the message is really
 * in the mailbox, reads it, and follows its link.
 */
import type { APIRequestContext } from '@playwright/test';
import { MAILPIT_URL } from './ports.ts';

export interface CaughtEmail {
  id: string;
  to: string;
  subject: string;
  text: string;
  /** The first address in the body: the email's one action. */
  link: string;
  /** Where Mailpit shows this message, for a screenshot. */
  viewUrl: string;
}

interface Summary {
  ID: string;
  Subject: string;
}

const search = (to: string): string =>
  `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`;

/** Every message Mailpit holds for an address, newest first. */
export async function emailsTo(request: APIRequestContext, to: string): Promise<Summary[]> {
  const response = await request.get(search(to));
  if (!response.ok()) throw new Error(`Mailpit answered ${response.status()}.`);
  return ((await response.json()) as { messages: Summary[] }).messages;
}

/**
 * Waits until a message for `to` has arrived whose subject contains `subject`.
 * `after` skips messages this many deep, for an address that gets more than one.
 */
export async function waitForEmail(
  request: APIRequestContext,
  to: string,
  subject: string,
  timeoutMs = 20_000,
  /** A receipt carries no link: then none is asked for. */
  needsLink = true,
): Promise<CaughtEmail> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const match = (await emailsTo(request, to)).find((message) =>
      message.Subject.includes(subject),
    );
    if (match !== undefined) {
      const response = await request.get(`${MAILPIT_URL}/api/v1/message/${match.ID}`);
      const body = (await response.json()) as { Text: string };
      const link = /https?:\/\/\S+/.exec(body.Text)?.[0] ?? (needsLink ? undefined : '');
      if (link === undefined) throw new Error(`The email "${match.Subject}" has no link.`);
      return {
        id: match.ID,
        to,
        subject: match.Subject,
        text: body.Text,
        link,
        viewUrl: `${MAILPIT_URL}/view/${match.ID}`,
      };
    }
    if (Date.now() > deadline) {
      throw new Error(`No email with "${subject}" arrived for ${to} within ${timeoutMs} ms.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export interface CaughtAttachment {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** The files a caught email carries, as Mailpit received them. */
export async function attachmentsOf(
  request: APIRequestContext,
  id: string,
): Promise<CaughtAttachment[]> {
  const response = await request.get(`${MAILPIT_URL}/api/v1/message/${id}`);
  const parts = (
    (await response.json()) as {
      Attachments?: { PartID: string; FileName: string; ContentType: string }[];
    }
  ).Attachments;
  return Promise.all(
    (parts ?? []).map(async (part) => ({
      filename: part.FileName,
      contentType: part.ContentType,
      body: await (
        await request.get(`${MAILPIT_URL}/api/v1/message/${id}/part/${part.PartID}`)
      ).body(),
    })),
  );
}

/**
 * Gives an email that should NOT exist time to arrive, then reports how many did.
 * Used to prove that nothing is sent before a person approves, and that a
 * preview never reaches the mail catcher at all.
 */
export async function countAfterWaiting(
  request: APIRequestContext,
  to: string,
  waitMs = 2500,
): Promise<number> {
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return (await emailsTo(request, to)).length;
}
