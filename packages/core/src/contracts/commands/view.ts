/**
 * Reading a studio's contracts (ADR 0058): the list, and one contract with
 * what fills its fields, what keeps it from being sent, what it says, who
 * signed it, and its executed PDF.
 */
import { CONTRACT_STATUSES, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import {
  FIELD_KEYS,
  fieldsIn,
  mergeBlocks,
  mergeProblems,
  readTemplate,
  type FieldKey,
} from '../domain/merge.ts';
import { STARTER_WORDING } from '../domain/starters.ts';
import { contractValues, knownValues } from '../domain/terms.ts';
import { fieldSources, localeOf, nameOf } from './load.ts';

const blockSchema = z.strictObject({ kind: z.enum(['heading', 'paragraph']), text: z.string() });

export const signatureSchema = z.strictObject({
  party: z.enum(['client', 'studio']),
  signerName: z.string(),
  method: z.enum(['drawn', 'typed']),
  mark: z.string(),
  consent: z.string(),
  contentHash: z.string(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  signedAt: z.iso.datetime(),
});

export const asSignature = (
  row: queries.contracts.ContractSignature,
): z.input<typeof signatureSchema> => ({
  party: row.party,
  signerName: row.signerName,
  method: row.method,
  mark: row.mark,
  consent: row.consent,
  contentHash: row.contentHash,
  ipAddress: row.ipAddress,
  userAgent: row.userAgent,
  signedAt: row.signedAt.toISOString(),
});

export const contractList = defineCommand({
  name: 'contract.list',
  summary: "List the studio's contracts, newest first: of everybody, or of one client.",
  input: z.strictObject({ clientId: z.uuid().optional() }),
  output: z.strictObject({
    contracts: z.array(
      z.strictObject({
        id: z.uuid(),
        title: z.string(),
        status: z.enum(CONTRACT_STATUSES),
        client: z.strictObject({ id: z.uuid(), name: z.string() }),
        sentAt: z.iso.datetime().nullable(),
        openUntil: z.iso.datetime().nullable(),
        executedAt: z.iso.datetime().nullable(),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
  permission: 'contracts:read',
  effect: 'read',
  async handler(ctx, { clientId }) {
    const rows = await queries.contracts.listContracts(
      ctx.tx,
      clientId === undefined ? {} : { clientId },
    );
    return {
      contracts: rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        client: { id: row.clientId, name: row.clientName },
        sentAt: row.sentAt?.toISOString() ?? null,
        openUntil: row.openUntil?.toISOString() ?? null,
        executedAt: row.executedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  },
});

const problemSchema = z.union([
  z.strictObject({ code: z.literal('unknown-field'), token: z.string() }),
  z.strictObject({ code: z.literal('missing-field'), key: z.enum(FIELD_KEYS) }),
  z.strictObject({ code: z.literal('empty-template') }),
]);

export const contractView = defineCommand({
  name: 'contract.view',
  summary:
    'Read one contract: its fields and what fills them, what it says, its signatures and its PDF.',
  input: z.strictObject({ id: z.uuid() }),
  output: z.strictObject({
    id: z.uuid(),
    ref: z.string(),
    title: z.string(),
    locale: z.enum(['de', 'en']),
    /** The studio's clock, for the moments of the audit trail. */
    timeZone: z.string(),
    studioName: z.string(),
    status: z.enum(CONTRACT_STATUSES),
    client: z.strictObject({ id: z.uuid(), name: z.string(), email: z.string().nullable() }),
    templateId: z.uuid().nullable(),
    /** The template began as a platform starter whose wording nobody has checked yet. */
    starter: z.string().nullable(),
    /** Whether anybody has checked the starters' wording yet (plan decision 20). */
    starterWording: z.enum(['draft', 'reviewed']),
    appointmentId: z.uuid().nullable(),
    body: z.string(),
    /** Each field the text names: what the studio typed, what the app knows, and what is used. */
    fields: z.array(
      z.strictObject({
        key: z.enum(FIELD_KEYS),
        typed: z.string().nullable(),
        known: z.string().nullable(),
      }),
    ),
    problems: z.array(problemSchema),
    /** What it says: filled in as of now while a draft, the snapshot once sent. */
    blocks: z.array(blockSchema),
    contentHash: z.string().nullable(),
    sentAt: z.iso.datetime().nullable(),
    openUntil: z.iso.datetime().nullable(),
    declinedAt: z.iso.datetime().nullable(),
    declineReason: z.string().nullable(),
    closedAt: z.iso.datetime().nullable(),
    executedAt: z.iso.datetime().nullable(),
    signatures: z.array(signatureSchema),
    file: z.strictObject({ sha256: z.string(), sizeBytes: z.int(), key: z.string() }).nullable(),
  }),
  permission: 'contracts:read',
  effect: 'read',
  async handler(ctx, { id }) {
    const contract = await queries.contracts.findContract(ctx.tx, id);
    if (contract === undefined) throw new CommandError('not_found', 'contract');
    const client = await queries.clients.findClient(ctx.tx, contract.clientId);
    if (client === undefined) throw new CommandError('not_found', 'client');
    const template =
      contract.templateId === null
        ? undefined
        : await queries.contracts.findTemplate(ctx.tx, contract.templateId);
    const typed = contract.values as Partial<Record<FieldKey, string>>;
    const templateBlocks = readTemplate(contract.body);
    const draft = contract.status === 'draft';
    const sources = draft ? await fieldSources(ctx.tx, ctx.studioId, contract, ctx.now) : undefined;
    const known = sources === undefined ? {} : knownValues(sources);
    const values = sources === undefined ? {} : contractValues(sources, typed);
    const signatures = await queries.contracts.signaturesOf(ctx.tx, contract.id);
    const file = await queries.contracts.fileOfContract(ctx.tx, contract.id);
    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    ctx.entity('contract', contract.id);
    return {
      id: contract.id,
      ref: contract.ref,
      title: contract.title,
      locale: localeOf(contract.locale),
      timeZone: studio?.timeZone ?? 'UTC',
      studioName: studio?.name ?? '',
      status: contract.status,
      client: { id: client.id, name: nameOf(client), email: client.email },
      templateId: contract.templateId,
      starter: template?.starter ?? null,
      starterWording: STARTER_WORDING.status,
      appointmentId: contract.appointmentId,
      body: contract.body,
      fields: draft
        ? fieldsOfBody(templateBlocks).map((key) => ({
            key,
            typed: typed[key] ?? null,
            known: known[key] ?? null,
          }))
        : [],
      problems: draft ? mergeProblems(templateBlocks, values) : [],
      blocks: draft ? mergeBlocks(templateBlocks, values) : (contract.blocks ?? []),
      contentHash: contract.contentHash,
      sentAt: contract.sentAt?.toISOString() ?? null,
      openUntil: contract.openUntil?.toISOString() ?? null,
      declinedAt: contract.declinedAt?.toISOString() ?? null,
      declineReason: contract.declineReason,
      closedAt: contract.closedAt?.toISOString() ?? null,
      executedAt: contract.executedAt?.toISOString() ?? null,
      signatures: signatures.map(asSignature),
      file:
        file === undefined
          ? null
          : { sha256: file.sha256, sizeBytes: file.sizeBytes, key: file.storageKey },
    };
  },
});

/** The known fields a text names, in the order the editor offers them. */
const fieldsOfBody = (blocks: ReturnType<typeof readTemplate>): FieldKey[] => {
  const named = new Set(fieldsIn(blocks).known);
  return FIELD_KEYS.filter((key) => named.has(key));
};
