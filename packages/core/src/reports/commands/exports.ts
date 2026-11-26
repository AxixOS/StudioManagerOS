/**
 * A studio's data and a client's (ADR 0060). The studio's leaves only by a
 * proposal the owner approves and a job that writes it out; a client's is
 * read for their request; a client's erasure is a proposal that keeps what
 * the law keeps. All of them are closed to every AI door.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';

const DAY = 86_400_000;
/** How long an export may be downloaded. */
export const EXPORT_DAYS = 7;
/** Where an export lies: made from ids, never from a name. */
export const exportKey = (studioId: string, exportId: string): string =>
  `exports/${studioId}/${exportId}.json`;

export const studioExport = defineCommand({
  name: 'studio.export',
  summary: "Write out all of the studio's data for its owner to download.",
  input: z.strictObject({}),
  output: z.strictObject({ exportId: z.uuid() }),
  permission: 'studio:export',
  effect: 'send',
  category: 'data-export',
  preview() {
    return Promise.resolve({ facts: [{ key: 'days', value: String(EXPORT_DAYS) }] });
  },
  async handler(ctx) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'owner_only');
    const row = await queries.exports.insertExport(ctx.tx, {
      studioId: ctx.studioId,
      requestedBy: ctx.actor.userId,
      approvalId: ctx.approvalId,
    });
    await ctx.emit('studio/export.approved', { studioId: ctx.studioId, exportId: row.id });
    ctx.entity('data-export', row.id);
    return { exportId: row.id };
  },
});

const exportSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(['building', 'ready', 'failed']),
  key: z.string().nullable(),
  byteSize: z.int().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  /** Ready and not past its last day. */
  downloadable: z.boolean(),
});

export const studioExports = defineCommand({
  name: 'studio.exports',
  summary: "List the studio's data exports and whether each can still be downloaded.",
  input: z.strictObject({}),
  output: z.strictObject({ exports: z.array(exportSchema) }),
  permission: 'studio:export',
  effect: 'read',
  category: 'data-export',
  async handler(ctx) {
    return {
      exports: (await queries.exports.listExports(ctx.tx)).map((row) => ({
        id: row.id,
        status: row.status,
        key: row.objectKey,
        byteSize: row.byteSize,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt?.toISOString() ?? null,
        downloadable: row.status === 'ready' && row.expiresAt !== null && row.expiresAt > ctx.now,
      })),
    };
  },
});

export const studioExportData = defineCommand({
  name: 'studio.export-data',
  summary: 'Load every row of the studio for its export file, without any secret column.',
  input: z.strictObject({ exportId: z.uuid() }),
  output: z.strictObject({
    key: z.string(),
    building: z.boolean(),
    data: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  }),
  permission: 'exports:build',
  effect: 'read',
  category: 'data-export',
  async handler(ctx, { exportId }) {
    const row = await queries.exports.findExport(ctx.tx, exportId);
    if (row === undefined) throw new CommandError('not_found', 'export');
    return {
      key: exportKey(ctx.studioId, exportId),
      building: row.status === 'building',
      data: row.status === 'building' ? await queries.exports.studioData(ctx.tx) : {},
    };
  },
});

export const studioExportReady = defineCommand({
  name: 'studio.export-ready',
  summary: 'Record that the studio’s export file was written, or that it could not be.',
  input: z.strictObject({
    exportId: z.uuid(),
    outcome: z.enum(['ready', 'failed']),
    byteSize: z.int().nonnegative().nullable(),
  }),
  output: z.strictObject({ status: z.enum(['ready', 'failed']) }),
  permission: 'exports:build',
  effect: 'write',
  category: 'data-export',
  async handler(ctx, { exportId, outcome, byteSize }) {
    await queries.exports.settleExport(ctx.tx, exportId, {
      status: outcome,
      objectKey: outcome === 'ready' ? exportKey(ctx.studioId, exportId) : null,
      byteSize: outcome === 'ready' ? byteSize : null,
      readyAt: outcome === 'ready' ? ctx.now : null,
      expiresAt: outcome === 'ready' ? new Date(ctx.now.getTime() + EXPORT_DAYS * DAY) : null,
    });
    ctx.entity('data-export', exportId);
    return { status: outcome };
  },
});

export const clientExport = defineCommand({
  name: 'client.export',
  summary: 'Read everything the studio keeps about one client, for their request to see it.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  permission: 'clients:export',
  effect: 'read',
  category: 'data-export',
  async handler(ctx, { clientId }) {
    if ((await queries.clients.findClient(ctx.tx, clientId)) === undefined) {
      throw new CommandError('not_found', 'client');
    }
    ctx.entity('client', clientId);
    return queries.exports.clientData(ctx.tx, clientId);
  },
});

export const clientErase = defineCommand({
  name: 'client.erase',
  summary:
    'Erase a client on their request: everything but the invoices, credit notes, payments and contracts the law keeps.',
  input: z.strictObject({ clientId: z.uuid() }),
  output: z.strictObject({ erased: z.literal(true) }),
  permission: 'clients:erase',
  effect: 'delete',
  async preview(ctx, { clientId }) {
    const client = await queries.clients.findClient(ctx.tx, clientId);
    if (client === undefined) throw new CommandError('not_found', 'client');
    return {
      facts: [
        { key: 'name', value: `${client.firstName} ${client.lastName}`.trim() },
        { key: 'email', value: client.email ?? '' },
      ],
    };
  },
  async handler(ctx, { clientId }) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    const client = await queries.clients.findClient(ctx.tx, clientId);
    if (client === undefined) throw new CommandError('not_found', 'client');
    if (client.erasedAt !== null) throw new CommandError('conflict', 'already_erased');
    // A gallery holds photographs of the client: the studio removes it first, as any gallery.
    if ((await queries.exports.liveGalleriesOf(ctx.tx, clientId)) > 0) {
      throw new CommandError('conflict', 'client_has_galleries');
    }
    await queries.exports.eraseClient(ctx.tx, clientId, ctx.now);
    ctx.entity('client', clientId);
    return { erased: true as const };
  },
});
