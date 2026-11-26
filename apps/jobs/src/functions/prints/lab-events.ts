/**
 * What the print lab says (ADR 0055), by its events and by the sweep.
 *
 * The webhook, `POST /webhooks/whcc/<name>`, finds the studio by the random
 * name in its address, checks the signature over the raw body with that
 * studio's own subscription secret, reads the few facts that matter, and keeps
 * them once. A job acts on them. A bad signature is a 400 and nothing is read;
 * an event nobody here acts on is answered 200 and dropped.
 *
 * Every 30 minutes the sweep asks the lab about orders still on their way: a
 * paid order that was never placed is placed (with the same key), and a
 * placed one is asked where it is, in case an event was lost.
 */
import { commands } from '@studio/core';
import { unseal } from '@studio/core/booking';
import {
  LAB_SIGNING_SEAL,
  labEventFacts,
  orderIdOfReference,
  readLabEvent,
  verifyLabSignature,
  type LabEventFacts,
} from '@studio/core/prints';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';
import { placeOrder, type Deps } from './print-jobs.ts';
import { LabRefused, readSubmission, type SubmissionState } from './whcc-calls.ts';

const MAX_BODY_BYTES = 256 * 1024;
/** A paid order nobody placed after this long is placed by the sweep. */
const PLACE_AFTER_MS = 10 * 60_000;

export interface LabAnswer {
  status: 200 | 400 | 404 | 413;
  body: { received: boolean; kept?: boolean; reason?: string };
}

export async function receiveLabEvent(
  c: Pick<Container, 'kernel' | 'db' | 'env'>,
  ref: string,
  body: string,
  signature: string | undefined,
  now: Date = new Date(),
): Promise<LabAnswer> {
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
    return { status: 413, body: { received: false, reason: 'too_large' } };
  }
  const studioId = await c.db.studioForLabWebhook(ref);
  if (studioId === undefined) return { status: 404, body: { received: false, reason: 'unknown' } };
  const jobs = asJobs(studioId);
  const { sealedSigningSecret } = await runAsJobs(
    c.kernel.run(commands.print.eventSecret, {}, jobs),
  );
  const secret =
    sealedSigningSecret === null
      ? undefined
      : unseal(c.env.AUTH_SECRET, sealedSigningSecret, LAB_SIGNING_SEAL);
  if (secret === undefined) return { status: 400, body: { received: false, reason: 'not_set_up' } };
  const verdict = verifyLabSignature(secret, signature, body, now);
  if (verdict !== 'valid') return { status: 400, body: { received: false, reason: verdict } };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { status: 400, body: { received: false, reason: 'unreadable' } };
  }
  const facts = readLabEvent(parsed);
  if (facts === undefined)
    return { status: 200, body: { received: true, kept: false, reason: 'not_acted_on' } };
  const kept = await runAsJobs(c.kernel.run(commands.print.recordEvent, { facts }, jobs));
  return { status: 200, body: { received: true, kept: kept.eventId !== null } };
}

/** What the lab's own record of a submission says, as the same facts an event carries. */
export function factsOfSubmission(state: SubmissionState): LabEventFacts | undefined {
  const order = state.orders?.[0];
  const shipment = order?.shipments?.[0];
  const type =
    state.status === 'shipped'
      ? 'shipped'
      : state.status === 'canceled'
        ? 'cancelled'
        : state.status === 'failed'
          ? 'rejected'
          : undefined;
  if (type === undefined) return undefined;
  const parsed = labEventFacts.safeParse({
    eventKey: `${state.id}:${order?.id ?? '-'}:${type}:sweep`,
    type,
    orderId: state.reference == null ? null : (orderIdOfReference(state.reference) ?? null),
    submissionId: state.id,
    labOrderId: order?.id ?? null,
    carrier: shipment?.carrier ?? null,
    trackingNumber: shipment?.trackingNumber ?? null,
    trackingUrl:
      shipment?.trackingUrl != null && /^https:\/\//.test(shipment.trackingUrl)
        ? shipment.trackingUrl
        : null,
  });
  return parsed.success ? parsed.data : undefined;
}

export async function sweepStudio(c: Deps, studioId: string, now: Date): Promise<number> {
  const jobs = asJobs(studioId);
  const open = await runAsJobs(c.kernel.run(commands.print.open, {}, jobs));
  let moved = 0;
  for (const order of open) {
    if (order.status === 'paid' || order.status === 'placing') {
      if (now.getTime() - new Date(order.updatedAt).getTime() < PLACE_AFTER_MS) continue;
      if ((await placeOrder(c, studioId, order.orderId)) === 'placed') moved += 1;
      continue;
    }
    if (order.submissionId === null || order.sealedKey === null || c.lab === null) continue;
    const apiKey = unseal(c.env.AUTH_SECRET, order.sealedKey, 'lab-key');
    if (apiKey === undefined) continue;
    try {
      const state = await readSubmission(
        c.labFetch,
        { baseUrl: c.lab.baseUrl, apiKey },
        order.submissionId,
      );
      const facts = factsOfSubmission(state);
      if (facts === undefined) continue;
      const done = await runAsJobs(c.kernel.run(commands.print.recordStatus, { facts }, jobs));
      if (done.outcome !== 'nothing_new' && done.outcome !== 'not_ours') moved += 1;
    } catch (error) {
      // The lab no longer knows the key or the submission: the next sweep asks again.
      if (!(error instanceof LabRefused)) throw error;
    }
  }
  return moved;
}

export async function sweepPrints(
  c: Deps & Pick<Container, 'db'>,
  now: Date = new Date(),
): Promise<{ moved: number; failed: number }> {
  let moved = 0;
  let failed = 0;
  for (const studioId of await c.db.printOpenScopes()) {
    try {
      moved += await sweepStudio(c, studioId, now);
    } catch {
      failed += 1;
    }
  }
  return { moved, failed };
}

export const printSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'print.sweep',
      name: 'Ask the print lab about orders still on their way',
      triggers: [{ cron: '*/30 * * * *' }],
      retries: 2,
      concurrency: { limit: 1 },
    },
    async () => sweepPrints(c),
  );
