/**
 * Finding clients who are probably one person, merging them, and undoing a
 * merge (ADR 0046). The scores and the choice of whom to keep are pure
 * (`../domain/duplicates.ts`); here they meet the studio's rows.
 */
import { queries, type StudioTx } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { DUPLICATE_REASONS, findDuplicates } from '../domain/duplicates.ts';
import { completeness, fillGaps, type ClientFacts } from '../domain/merge.ts';
import { clientDto, toClientDtos } from './dto.ts';

const factsOf = (client: queries.clients.Client): ClientFacts => ({
  firstName: client.firstName,
  lastName: client.lastName,
  email: client.email,
  emailKey: client.emailKey,
  phone: client.phone,
  phoneKey: client.phoneKey,
  street: client.street,
  postcode: client.postcode,
  city: client.city,
  country: client.country,
  companyId: client.companyId,
  leadSourceId: client.leadSourceId,
  notes: client.notes,
});

async function listedClient(tx: StudioTx, clientId: string): Promise<queries.clients.Client> {
  const client = await queries.clients.findClient(tx, clientId);
  if (client === undefined || client.deletedAt !== null || client.mergedIntoId !== null) {
    throw new CommandError('not_found', 'client');
  }
  return client;
}

async function dtoOf(tx: StudioTx, client: queries.clients.Client) {
  const [dto] = await toClientDtos(tx, [client]);
  if (dto === undefined) throw new CommandError('not_found', 'client');
  return dto;
}

export const clientDuplicates = defineCommand({
  name: 'client.duplicates',
  summary: 'Find clients who are probably the same person, the most certain first.',
  input: z.strictObject({}),
  output: z.strictObject({
    groups: z.array(
      z.strictObject({
        score: z.int(),
        reasons: z.array(z.enum(DUPLICATE_REASONS)),
        /** The one to keep first. */
        clients: z.array(clientDto.extend({ enquiries: z.int() })),
      }),
    ),
  }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const clients = await queries.clients.listAllClients(ctx.tx);
    const activity = await queries.leads.leadCountsByClient(ctx.tx);
    const groups = findDuplicates(
      clients.map((client) => ({
        id: client.id,
        firstName: client.firstName,
        lastName: client.lastName,
        emailKey: client.emailKey,
        phoneKey: client.phoneKey,
        street: client.street,
        city: client.city,
        createdAt: client.createdAt,
        activity: activity.get(client.id) ?? 0,
        completeness: completeness(factsOf(client)),
      })),
    ).slice(0, 100);
    const byId = new Map(
      (await toClientDtos(ctx.tx, clients)).map((client) => [client.id, client]),
    );
    return {
      groups: groups.map((group) => ({
        score: group.score,
        reasons: group.reasons,
        clients: group.memberIds.flatMap((id) => {
          const client = byId.get(id);
          return client === undefined ? [] : [{ ...client, enquiries: activity.get(id) ?? 0 }];
        }),
      })),
    };
  },
});

export const clientMerge = defineCommand({
  name: 'client.merge',
  summary:
    'Merge one client into another: the first keeps everything it has and takes what it lacks.',
  input: z.strictObject({ survivorId: z.uuid(), mergedId: z.uuid() }),
  output: z.strictObject({ mergeId: z.uuid(), survivor: clientDto }),
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { survivorId, mergedId }) {
    if (survivorId === mergedId) throw new CommandError('conflict', 'same_client');
    const survivor = await listedClient(ctx.tx, survivorId);
    const merged = await listedClient(ctx.tx, mergedId);
    const before = factsOf(survivor);
    await queries.clients.restoreClientFields(
      ctx.tx,
      survivor.id,
      fillGaps(before, factsOf(merged)),
      ctx.now,
    );
    const leadIds = (await queries.leads.leadsOfClient(ctx.tx, merged.id)).map((lead) => lead.id);
    await queries.leads.moveLeads(ctx.tx, leadIds, survivor.id);
    await queries.clients.setMergedInto(ctx.tx, merged.id, survivor.id, ctx.now);
    const merge = await queries.clients.insertMerge(ctx.tx, {
      studioId: ctx.studioId,
      survivorId: survivor.id,
      mergedId: merged.id,
      survivorBefore: before,
      moved: { leads: leadIds },
      mergedByType: ctx.actor.kind,
      mergedById: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('client', survivor.id);
    return {
      mergeId: merge.id,
      survivor: await dtoOf(ctx.tx, await listedClient(ctx.tx, survivor.id)),
    };
  },
});

export const clientUnmerge = defineCommand({
  name: 'client.unmerge',
  summary: 'Undo a merge: both clients as they were, each with their own enquiries.',
  input: z.strictObject({ mergeId: z.uuid() }),
  output: z.strictObject({ survivor: clientDto, restored: clientDto }),
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { mergeId }) {
    const merge = await queries.clients.lockOpenMerge(ctx.tx, mergeId);
    if (merge === undefined) throw new CommandError('not_found', 'merge');
    if ((await queries.clients.laterOpenMerges(ctx.tx, merge)).length > 0) {
      throw new CommandError('conflict', 'later_merge');
    }
    const survivor = await listedClient(ctx.tx, merge.survivorId);
    const merged = await queries.clients.findClient(ctx.tx, merge.mergedId);
    if (merged === undefined) throw new CommandError('not_found', 'client');

    // Only a field that still holds what the merge wrote goes back: a change made since stays.
    const before = merge.survivorBefore as ClientFacts;
    const filled = fillGaps(before, factsOf(merged));
    const now = factsOf(survivor);
    const restored = Object.fromEntries(
      (Object.keys(now) as (keyof ClientFacts)[]).map((key) => [
        key,
        now[key] === filled[key] ? before[key] : now[key],
      ]),
    ) as unknown as ClientFacts;
    await queries.clients.restoreClientFields(ctx.tx, survivor.id, restored, ctx.now);
    await queries.leads.moveLeads(ctx.tx, merge.moved.leads ?? [], merged.id);
    await queries.clients.setMergedInto(ctx.tx, merged.id, null, ctx.now);
    await queries.clients.markMergeUndone(ctx.tx, merge.id, ctx.now);
    ctx.entity('client', survivor.id);
    return {
      survivor: await dtoOf(ctx.tx, await listedClient(ctx.tx, survivor.id)),
      restored: await dtoOf(ctx.tx, await listedClient(ctx.tx, merged.id)),
    };
  },
});
