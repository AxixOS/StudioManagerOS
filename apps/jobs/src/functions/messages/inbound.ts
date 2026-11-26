/**
 * The inbound provider's webhook (ADR 0059): `POST /webhooks/inbound`. The
 * signature is checked over the raw body the way Resend signs (Svix), the
 * email is read by its own schema, and the studio is found by the reply token
 * it was written to, or by the studio's own address at the inbound domain.
 * It is filed through the command layer, once per provider id. Nothing in it
 * is an instruction: it is what a client wrote, kept as text.
 */
import { commands } from '@studio/core';
import { hashMailToken, readInboundAddress, verifyInboundSignature } from '@studio/core/messages';
import { z } from 'zod';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

const MAX_TEXT = 100_000;

const received = z.object({
  type: z.literal('email.received'),
  created_at: z.string().optional(),
  data: z.object({
    email_id: z.string().min(1).max(200),
    from: z.string().max(320),
    to: z.array(z.string().max(320)).min(1).max(50),
    subject: z.string().max(2000).default(''),
    text: z.string().default(''),
  }),
});

type Answer = { status: 200 | 202 | 400 | 401; body: { received: boolean; filed?: string } };

export async function receiveInbound(
  c: Pick<Container, 'kernel' | 'db' | 'env'>,
  rawBody: string,
  headers: { id: string | undefined; timestamp: string | undefined; signature: string | undefined },
  now: Date = new Date(),
): Promise<Answer> {
  const secret = c.env.INBOUND_WEBHOOK_SECRET;
  const domain = c.env.INBOUND_DOMAIN;
  if (secret === undefined || domain === undefined)
    return { status: 202, body: { received: false } };
  const signed = verifyInboundSignature(
    secret,
    {
      id: headers.id ?? null,
      timestamp: headers.timestamp ?? null,
      signature: headers.signature ?? null,
    },
    rawBody,
    now,
  );
  if (!signed) return { status: 401, body: { received: false } };

  let event: z.infer<typeof received>;
  try {
    const parsed = received.safeParse(JSON.parse(rawBody));
    // Another kind of event is acknowledged and left alone.
    if (!parsed.success) return { status: 202, body: { received: false } };
    event = parsed.data;
  } catch {
    return { status: 400, body: { received: false } };
  }

  for (const to of event.data.to) {
    const address = readInboundAddress(to, domain);
    if (address === null) continue;
    const tokenHash = address.kind === 'reply' ? hashMailToken(address.token) : null;
    const studioId = await c.db.studioForInbound({
      tokenHash,
      slug: address.kind === 'studio' ? address.slug : null,
    });
    if (studioId === undefined) continue;
    const filed = await runAsJobs(
      c.kernel.run(
        commands.message.receive,
        {
          providerId: event.data.email_id,
          from: event.data.from,
          to,
          subject: event.data.subject.slice(0, 500),
          text: event.data.text.slice(0, MAX_TEXT),
          receivedAt: now.toISOString(),
          replyTokenHash: tokenHash,
        },
        asJobs(studioId),
      ),
    );
    return { status: 200, body: { received: true, filed: filed.filed } };
  }
  // Written to nobody we know: acknowledged, kept nowhere.
  return { status: 202, body: { received: false } };
}
