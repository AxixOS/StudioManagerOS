/**
 * The studio's clients. Removing one is marked and can be undone; a client
 * merged into another is out of every list until the merge is undone.
 */
import { CLIENT_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { actorId, CommandError, defineCommand } from '../../kernel/index.ts';
import { leadDto, toLeadDtos } from '../../leads/commands/dto.ts';
import { checkLinks, clientDto, clientFields, clientInput, nameOf, toClientDtos } from './dto.ts';

const LIST_SIZE = 200;

async function oneClient(
  tx: Parameters<typeof toClientDtos>[0],
  client: queries.clients.Client | undefined,
) {
  if (client === undefined) throw new CommandError('not_found', 'client');
  const [dto] = await toClientDtos(tx, [client]);
  if (dto === undefined) throw new CommandError('not_found', 'client');
  return dto;
}

export const clientList = defineCommand({
  name: 'client.list',
  summary: 'List the studio’s clients, newest first, or those a search finds.',
  input: z.strictObject({
    search: z.string().trim().max(100).optional(),
    companyId: z.uuid().optional(),
  }),
  output: z.strictObject({
    clients: z.array(clientDto),
    /** What the studio removed and can still put back. */
    removed: z.array(clientDto),
  }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, input) {
    const clients = await queries.clients.listClients(ctx.tx, { ...input, limit: LIST_SIZE });
    return {
      clients: await toClientDtos(ctx.tx, clients),
      removed: await toClientDtos(ctx.tx, await queries.clients.listRemovedClients(ctx.tx, 20)),
    };
  },
});

export const clientGet = defineCommand({
  name: 'client.get',
  summary: 'Show one client, with their enquiries and the merges into them that can be undone.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: z.strictObject({
    client: clientDto,
    leads: z.array(leadDto),
    merges: z.array(
      z.strictObject({ id: z.uuid(), mergedName: z.string(), mergedAt: z.iso.datetime() }),
    ),
  }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { clientId }) {
    const client = await queries.clients.findClient(ctx.tx, clientId);
    if (client === undefined || client.mergedIntoId !== null) {
      throw new CommandError('not_found', 'client');
    }
    const merges = await queries.clients.openMergesInto(ctx.tx, client.id);
    const names = await queries.clients.clientNames(
      ctx.tx,
      merges.map((merge) => merge.mergedId),
    );
    return {
      client: await oneClient(ctx.tx, client),
      leads: await toLeadDtos(ctx.tx, await queries.leads.leadsOfClient(ctx.tx, client.id)),
      merges: merges.map((merge) => {
        const name = names.get(merge.mergedId);
        return {
          id: merge.id,
          mergedName: name === undefined ? '' : nameOf(name),
          mergedAt: merge.mergedAt.toISOString(),
        };
      }),
    };
  },
});

export const clientAdd = defineCommand({
  name: 'client.add',
  summary: 'Add a client by hand.',
  input: clientInput,
  output: clientDto,
  permission: 'clients:edit',
  effect: 'write',
  // The assistant may prepare a client; a person adds them (ADR 0056).
  exposure: { assistant: 'propose', mcpStudio: 'propose' },
  preview(_ctx, input) {
    return Promise.resolve({
      facts: [
        { key: 'name', value: nameOf(input) },
        { key: 'email', value: input.email ?? '' },
        { key: 'phone', value: input.phone ?? '' },
      ],
    });
  },
  async handler(ctx, input) {
    await checkLinks(ctx.tx, input);
    const client = await queries.clients.insertClient(ctx.tx, {
      studioId: ctx.studioId,
      ...clientFields(input),
      createdByType: ctx.actor.kind,
      createdById: actorId(ctx.actor),
      now: ctx.now,
    });
    ctx.entity('client', client.id);
    return oneClient(ctx.tx, client);
  },
});

export const clientUpdate = defineCommand({
  name: 'client.update',
  summary: 'Change what the studio knows about a client.',
  input: z.strictObject({
    clientId: z.uuid(),
    client: clientInput,
    status: z.enum(CLIENT_STATUSES),
  }),
  output: clientDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { clientId, client: input, status }) {
    await checkLinks(ctx.tx, input);
    const client = await queries.clients.updateClient(
      ctx.tx,
      clientId,
      { ...clientFields(input), status },
      ctx.now,
    );
    if (client !== undefined) ctx.entity('client', client.id);
    return oneClient(ctx.tx, client);
  },
});

export const clientRemove = defineCommand({
  name: 'client.remove',
  summary: 'Take a client out of the lists. It can be put back.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: clientDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { clientId }) {
    const client = await queries.clients.setClientRemoved(ctx.tx, clientId, true, ctx.now);
    if (client !== undefined) ctx.entity('client', client.id);
    return oneClient(ctx.tx, client);
  },
});

export const clientRestore = defineCommand({
  name: 'client.restore',
  summary: 'Put a removed client back in the lists.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: clientDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { clientId }) {
    const client = await queries.clients.setClientRemoved(ctx.tx, clientId, false, ctx.now);
    if (client !== undefined) ctx.entity('client', client.id);
    return oneClient(ctx.tx, client);
  },
});
