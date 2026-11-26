/**
 * The jobs app's side of the print shop (ADR 0055). The job speaks to the lab;
 * these decide and record: the account's key and what came of connecting, the
 * catalogue, a print's lab price, claiming a paid order and what placing it
 * gave, and the lab's events, each kept once.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand, type CommandContext } from '../../kernel/index.ts';
import {
  labEventFacts,
  labReference,
  placingKey,
  statusAfter,
  usAddressSchema,
  type LabEventFacts,
} from '../domain/prints.ts';

const sizeSchema = z.strictObject({
  id: z.string().min(1).max(200),
  label: z.string().min(1).max(100),
  width: z.number(),
  height: z.number(),
});

export const printAccountJob = defineCommand({
  name: 'print.account-job',
  summary:
    'Load the studio’s lab account for the job that connects it: its sealed key and webhook name.',
  input: z.strictObject({}),
  output: z
    .strictObject({
      sealedKey: z.string(),
      webhookRef: z.string(),
      status: z.enum(['connecting', 'connected', 'failed']),
      subscriptionId: z.string().nullable(),
    })
    .nullable(),
  permission: 'prints:sync',
  effect: 'read',
  category: 'credentials',
  async handler(ctx) {
    const account = await queries.prints.findLabAccount(ctx.tx);
    return account === undefined
      ? null
      : {
          sealedKey: account.sealedKey,
          webhookRef: account.webhookRef,
          status: account.status,
          subscriptionId: account.subscriptionId,
        };
  },
});

export const printRecordAccount = defineCommand({
  name: 'print.record-account',
  summary:
    'Record what came of connecting the lab account: its subscription and catalogue, or why not.',
  input: z.strictObject({
    outcome: z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('connected'),
        subscriptionId: z.string().min(1).max(200),
        /** Sealed by the job; `null` when the subscription was there already. */
        sealedSigningSecret: z.string().max(4_000).nullable(),
        catalogue: z
          .array(
            z.strictObject({
              productRef: z.string().min(1).max(200),
              name: z.string().min(1).max(200),
              category: z.string().max(200).nullable(),
              sizes: z.array(sizeSchema).max(200),
            }),
          )
          .max(2_000),
      }),
      z.strictObject({
        kind: z.literal('failed'),
        failure: z.enum(['key_refused', 'lab_unreachable']),
      }),
    ]),
  }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'prints:sync',
  effect: 'write',
  category: 'credentials',
  redact: (input) => ({ kind: input.outcome.kind }),
  async handler(ctx, { outcome }) {
    if (outcome.kind === 'failed') {
      await queries.prints.setLabAccount(
        ctx.tx,
        { status: 'failed', failure: outcome.failure },
        ctx.now,
      );
      return { recorded: true as const };
    }
    await queries.prints.replaceCatalogue(ctx.tx, ctx.studioId, outcome.catalogue, ctx.now);
    await queries.prints.setLabAccount(
      ctx.tx,
      {
        status: 'connected',
        failure: null,
        subscriptionId: outcome.subscriptionId,
        ...(outcome.sealedSigningSecret === null
          ? {}
          : { sealedSigningSecret: outcome.sealedSigningSecret }),
        connectedAt: ctx.now,
        catalogueReadAt: ctx.now,
      },
      ctx.now,
    );
    return { recorded: true as const };
  },
});

export const printPriceJob = defineCommand({
  name: 'print.price-job',
  summary: 'Load what the job asks the lab a print’s price with.',
  input: z.strictObject({ productId: z.uuid() }),
  output: z
    .strictObject({ sealedKey: z.string(), productRef: z.string(), sizeId: z.string() })
    .nullable(),
  permission: 'prints:sync',
  effect: 'read',
  async handler(ctx, { productId }) {
    const product = await queries.prints.findPrintProduct(ctx.tx, productId);
    const account = await queries.prints.findLabAccount(ctx.tx);
    if (product === undefined || account?.status !== 'connected') return null;
    return { sealedKey: account.sealedKey, productRef: product.productRef, sizeId: product.sizeId };
  },
});

export const printRecordLabPrice = defineCommand({
  name: 'print.record-lab-price',
  summary: 'Record what the lab charges the studio for a print, for the admin only.',
  input: z.strictObject({ productId: z.uuid(), labPriceMinor: z.int().min(0) }),
  output: z.strictObject({ recorded: z.literal(true) }),
  permission: 'prints:sync',
  effect: 'write',
  async handler(ctx, { productId, labPriceMinor }) {
    await queries.prints.updatePrintProduct(
      ctx.tx,
      productId,
      { labPriceMinor, labPriceAt: ctx.now },
      ctx.now,
    );
    ctx.entity('print-product', productId);
    return { recorded: true as const };
  },
});

export const printClaim = defineCommand({
  name: 'print.claim',
  summary:
    'Claim a paid print order for placing, and load what it is placed with. Only one claim wins.',
  input: z.strictObject({ orderId: z.uuid() }),
  output: z
    .strictObject({
      sealedKey: z.string(),
      originalKey: z.string(),
      productRef: z.string(),
      sizeId: z.string(),
      quantity: z.int(),
      shipTo: usAddressSchema,
      returnAddress: usAddressSchema.nullable(),
      reference: z.string(),
      idempotencyKey: z.string(),
      /** The configured product built before, if a try got that far: placed again, never built twice. */
      labBuildId: z.string().nullable(),
    })
    .nullable(),
  permission: 'prints:place',
  effect: 'write',
  async handler(ctx, { orderId }) {
    const account = await queries.prints.findLabAccount(ctx.tx);
    if (account?.status !== 'connected') throw new CommandError('conflict', 'lab_not_connected');
    // `placing` again is the job's own retry after a failure half way: the key keeps it one order.
    const order = await queries.prints.claimForPlacing(
      ctx.tx,
      orderId,
      ['paid', 'placing', 'failed'],
      ctx.now,
    );
    if (order === undefined) return null;
    const asset = await queries.media.findAsset(ctx.tx, order.assetId);
    if (asset === undefined) throw new CommandError('not_found', 'photo');
    const settings = await queries.prints.findPrintSettings(ctx.tx);
    ctx.entity('print-order', order.id);
    return {
      sealedKey: account.sealedKey,
      originalKey: asset.originalKey,
      productRef: order.productRef,
      sizeId: order.sizeId,
      quantity: order.quantity,
      shipTo: usAddressSchema.parse(order.shipTo),
      returnAddress: usAddressSchema
        .nullable()
        .catch(null)
        .parse(settings?.returnAddress ?? null),
      reference: labReference(order.id),
      idempotencyKey: placingKey(order.id),
      labBuildId: order.labBuildId,
    };
  },
});

export const printRecordBuild = defineCommand({
  name: 'print.record-build',
  summary:
    'Record the configured product a print order will be placed from, before it is submitted.',
  input: z.strictObject({ orderId: z.uuid(), labBuildId: z.string().min(1).max(200) }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'prints:place',
  effect: 'write',
  async handler(ctx, { orderId, labBuildId }) {
    const order = await queries.prints.lockPrintOrder(ctx.tx, orderId);
    if (order === undefined) throw new CommandError('not_found', 'print_order');
    if (order.status !== 'placing' || order.labBuildId !== null) return { recorded: false };
    await queries.prints.setPrintOrder(ctx.tx, order.id, { labBuildId }, ctx.now);
    ctx.entity('print-order', order.id);
    return { recorded: true };
  },
});

export const printRecordPlacing = defineCommand({
  name: 'print.record-placing',
  summary: 'Record what placing a print order gave: the lab’s submission, or why it failed.',
  input: z.strictObject({
    orderId: z.uuid(),
    outcome: z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('placed'),
        submissionId: z.string().min(1).max(200),
        labOrderId: z.string().max(200).nullable(),
      }),
      z.strictObject({
        kind: z.literal('failed'),
        failure: z.enum(['refused', 'image_unreadable', 'lab_not_connected']),
      }),
    ]),
  }),
  output: z.strictObject({ recorded: z.boolean() }),
  permission: 'prints:place',
  effect: 'write',
  async handler(ctx, { orderId, outcome }) {
    const order = await queries.prints.lockPrintOrder(ctx.tx, orderId);
    if (order === undefined) throw new CommandError('not_found', 'print_order');
    if (order.status !== 'placing') return { recorded: false };
    await queries.prints.setPrintOrder(
      ctx.tx,
      order.id,
      outcome.kind === 'placed'
        ? {
            status: 'placed',
            submissionId: outcome.submissionId,
            labOrderId: outcome.labOrderId,
            placedAt: ctx.now,
          }
        : { status: 'failed', failure: outcome.failure },
      ctx.now,
    );
    ctx.entity('print-order', order.id);
    return { recorded: true };
  },
});

export const printEventSecret = defineCommand({
  name: 'print.event-secret',
  summary:
    'Load the sealed signing secret of the studio’s lab subscription, to check an event with.',
  input: z.strictObject({}),
  output: z.strictObject({ sealedSigningSecret: z.string().nullable() }),
  permission: 'prints:place',
  effect: 'read',
  category: 'webhooks',
  async handler(ctx) {
    const account = await queries.prints.findLabAccount(ctx.tx);
    return { sealedSigningSecret: account?.sealedSigningSecret ?? null };
  },
});

export const printRecordEvent = defineCommand({
  name: 'print.record-event',
  summary: 'Keep an event the lab sent, once, and have a job act on it.',
  input: z.strictObject({ facts: labEventFacts }),
  output: z.strictObject({ eventId: z.uuid().nullable() }),
  permission: 'prints:place',
  effect: 'write',
  category: 'webhooks',
  async handler(ctx, { facts }) {
    const id = await queries.prints.keepLabEvent(ctx.tx, {
      studioId: ctx.studioId,
      eventKey: facts.eventKey,
      type: facts.type,
      facts,
    });
    if (id !== undefined) {
      await ctx.emit('print/event.received', { studioId: ctx.studioId, eventId: id });
      ctx.entity('lab-event', id);
    }
    return { eventId: id ?? null };
  },
});

/** Moves an order on by what the lab said of it; never back. */
async function apply(ctx: CommandContext, tx: StudioTx, facts: LabEventFacts): Promise<string> {
  const order =
    facts.orderId !== null
      ? await queries.prints.lockPrintOrder(tx, facts.orderId)
      : facts.submissionId === null
        ? undefined
        : await queries.prints.orderBySubmission(tx, facts.submissionId);
  if (order === undefined) return 'not_ours';
  if (
    facts.submissionId !== null &&
    order.submissionId !== null &&
    facts.submissionId !== order.submissionId
  ) {
    return 'not_ours';
  }
  const next = statusAfter(order.status, facts.type);
  if (next === undefined) return 'nothing_new';
  await queries.prints.setPrintOrder(
    tx,
    order.id,
    {
      status: next,
      ...(facts.labOrderId === null ? {} : { labOrderId: facts.labOrderId }),
      ...(next === 'shipped'
        ? {
            carrier: facts.carrier,
            trackingNumber: facts.trackingNumber,
            trackingUrl: facts.trackingUrl,
            shippedAt: ctx.now,
          }
        : {}),
      ...(next === 'rejected' ? { failure: 'rejected' } : {}),
    },
    ctx.now,
  );
  ctx.entity('print-order', order.id);
  return next;
}

export const printProcessEvent = defineCommand({
  name: 'print.process-event',
  summary:
    'Act on a kept lab event: the order moves on to accepted, shipped, rejected or cancelled.',
  input: z.strictObject({ eventId: z.uuid() }),
  output: z.strictObject({ outcome: z.string() }),
  permission: 'prints:place',
  effect: 'write',
  async handler(ctx, { eventId }) {
    const event = await queries.prints.findLabEvent(ctx.tx, eventId);
    if (event === undefined) throw new CommandError('not_found', 'lab_event');
    if (event.processedAt !== null) return { outcome: event.outcome ?? 'done' };
    const facts = labEventFacts.parse(event.facts);
    const outcome = await apply(ctx, ctx.tx, facts);
    await queries.prints.markLabEventProcessed(ctx.tx, event.id, outcome, ctx.now);
    return { outcome };
  },
});

export const printOpen = defineCommand({
  name: 'print.open',
  summary: 'The print orders still on their way, for the sweep that asks the lab about them.',
  input: z.strictObject({}),
  output: z.array(
    z.strictObject({
      orderId: z.uuid(),
      status: z.string(),
      submissionId: z.string().nullable(),
      sealedKey: z.string().nullable(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  permission: 'prints:place',
  effect: 'read',
  async handler(ctx) {
    const account = await queries.prints.findLabAccount(ctx.tx);
    return (await queries.prints.openPrintOrders(ctx.tx)).map((order) => ({
      orderId: order.id,
      status: order.status,
      submissionId: order.submissionId,
      sealedKey: account?.status === 'connected' ? account.sealedKey : null,
      updatedAt: order.updatedAt.toISOString(),
    }));
  },
});

export const printRecordStatus = defineCommand({
  name: 'print.record-status',
  summary: 'Record where the lab says an order is, as the sweep found it: the same as an event.',
  input: z.strictObject({ facts: labEventFacts }),
  output: z.strictObject({ outcome: z.string() }),
  permission: 'prints:place',
  effect: 'write',
  async handler(ctx, { facts }) {
    return { outcome: await apply(ctx, ctx.tx, facts) };
  },
});
