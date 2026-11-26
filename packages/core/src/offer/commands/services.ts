/**
 * What a studio offers, and its lead sources. The list of services with their
 * prices is the studio's price list: one list, kept here, that the booking and
 * invoicing phases build on.
 *
 * A price is typed by a person or confirmed on the studio's own website. It is
 * whole (a kind, an amount, a currency) or absent, and nothing fills the gap.
 */
import { queries, SERVICE_PRICE_KINDS } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { currencySchema } from '../../studios/domain/settings.ts';

const priceSchema = z.strictObject({
  kind: z.enum(SERVICE_PRICE_KINDS),
  /** In minor units: 29000 is 290.00. */
  amountMinor: z.int().min(1, 'price_missing').max(100_000_000, 'price_too_high'),
  currency: currencySchema,
});

const writable = z.strictObject({
  name: z.string().trim().min(1, 'name_missing').max(120, 'name_too_long'),
  description: z.string().trim().max(400, 'description_too_long').nullable(),
  price: priceSchema.nullable(),
});

export const serviceDto = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  price: z
    .strictObject({
      kind: z.enum(SERVICE_PRICE_KINDS),
      amountMinor: z.int(),
      currency: z.string(),
    })
    .nullable(),
  /** `true`: read from the studio's old website, and not yet looked at by a person. */
  fromOldSite: z.boolean(),
  removedAt: z.iso.datetime().nullable(),
});
export type ServiceDto = z.infer<typeof serviceDto>;

export function toServiceDto(service: queries.offer.Service): ServiceDto {
  const { priceKind, amountMinor, currency } = service;
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    price:
      priceKind === null || amountMinor === null || currency === null
        ? null
        : { kind: priceKind, amountMinor, currency },
    fromOldSite:
      service.createdByType === 'system' &&
      service.updatedAt.getTime() === service.createdAt.getTime(),
    removedAt: service.deletedAt?.toISOString() ?? null,
  };
}

const emptyAsNull = (text: string | null): string | null =>
  text === null || text === '' ? null : text;

export const serviceList = defineCommand({
  name: 'service.list',
  summary: 'List what the studio offers, with prices where it has stated them.',
  input: z.strictObject({}),
  output: z.strictObject({
    services: z.array(serviceDto),
    /** What the studio removed and can still put back. */
    removed: z.array(serviceDto),
    /** The currency a new price is typed in. */
    currency: z.string(),
  }),
  permission: 'offer:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    return {
      services: (await queries.offer.listServices(ctx.tx)).map(toServiceDto),
      removed: (await queries.offer.listRemovedServices(ctx.tx, 20)).map(toServiceDto),
      currency: studio.currency,
    };
  },
});

export const serviceAdd = defineCommand({
  name: 'service.add',
  summary: 'Add something the studio offers to its list.',
  input: writable,
  output: serviceDto,
  permission: 'offer:edit',
  effect: 'write',
  async handler(ctx, input) {
    const service = await queries.offer.insertService(ctx.tx, {
      studioId: ctx.studioId,
      name: input.name,
      description: emptyAsNull(input.description),
      price: input.price,
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('service', service.id);
    return toServiceDto(service);
  },
});

export const serviceUpdate = defineCommand({
  name: 'service.update',
  summary: 'Change the name, the description or the price of something the studio offers.',
  input: writable.extend({ serviceId: z.uuid() }),
  output: serviceDto,
  permission: 'offer:edit',
  effect: 'write',
  async handler(ctx, { serviceId, ...change }) {
    const service = await queries.offer.updateService(
      ctx.tx,
      serviceId,
      { ...change, description: emptyAsNull(change.description) },
      ctx.now,
    );
    if (service === undefined) throw new CommandError('not_found', 'service');
    ctx.entity('service', service.id);
    return toServiceDto(service);
  },
});

export const serviceRemove = defineCommand({
  name: 'service.remove',
  summary: 'Take something off the list of what the studio offers. It can be put back.',
  input: z.strictObject({ serviceId: z.uuid() }),
  output: serviceDto,
  permission: 'offer:edit',
  effect: 'write',
  async handler(ctx, { serviceId }) {
    const service = await queries.offer.removeService(ctx.tx, serviceId, ctx.now);
    if (service === undefined) throw new CommandError('not_found', 'service');
    ctx.entity('service', service.id);
    return toServiceDto(service);
  },
});

export const serviceRestore = defineCommand({
  name: 'service.restore',
  summary: 'Put a removed service back on the list.',
  input: z.strictObject({ serviceId: z.uuid() }),
  output: serviceDto,
  permission: 'offer:edit',
  effect: 'write',
  async handler(ctx, { serviceId }) {
    const service = await queries.offer.restoreService(ctx.tx, serviceId, ctx.now);
    if (service === undefined) throw new CommandError('not_found', 'service');
    ctx.entity('service', service.id);
    return toServiceDto(service);
  },
});

export const leadSourceList = defineCommand({
  name: 'lead-source.list',
  summary: 'List where the studio’s enquiries come from.',
  input: z.strictObject({}),
  output: z.strictObject({
    sources: z.array(z.strictObject({ id: z.uuid(), name: z.string() })),
  }),
  permission: 'offer:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const sources = await queries.offer.listLeadSources(ctx.tx);
    return { sources: sources.map(({ id, name }) => ({ id, name })) };
  },
});
