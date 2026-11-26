import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { appointments } from './booking.ts';
import { clients } from './clients.ts';
import { studios } from './studios.ts';

export const CONTRACT_STATUSES = [
  'draft',
  'sent',
  'signed',
  'executed',
  'declined',
  'expired',
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const SIGNING_PARTIES = ['client', 'studio'] as const;
export type SigningParty = (typeof SIGNING_PARTIES)[number];

/** A piece of a contract as kept: a heading, or a paragraph (ADR 0058). */
export type StoredContractBlock = { kind: 'heading' | 'paragraph'; text: string };

/**
 * What a studio writes its contracts from (ADR 0058): headings and paragraphs
 * with fields in brackets. Archived, never deleted. `starter` names the
 * platform's starter it was copied from, whose wording is a draft until
 * checked.
 */
export const contractTemplates = pgTable(
  'contract_templates',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    locale: text('locale').notNull(),
    body: text('body').notNull(),
    starter: text('starter'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('contract_templates_studio_id_id_key').on(table.studioId, table.id),
    check('contract_templates_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check('contract_templates_locale_is_known', sql`${table.locale} in ('de', 'en')`),
    check('contract_templates_body_fits', sql`length(${table.body}) <= 60000`),
  ],
);

/**
 * One contract for one client (ADR 0058). A draft holds its own copy of the
 * template's text and the values the studio typed; sending takes the snapshot
 * (`blocks`, `content_hash`), and from then on the database refuses to change
 * what it says.
 */
export const contracts = pgTable(
  'contracts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    clientId: uuid('client_id').notNull(),
    templateId: uuid('template_id'),
    appointmentId: uuid('appointment_id'),
    /** Its name in the portal's addresses: random, never the id. */
    ref: text('ref').notNull(),
    title: text('title').notNull(),
    locale: text('locale').notNull(),
    /** The text being written, fields still in brackets. */
    body: text('body').notNull(),
    /** What the studio typed over the values the app fills in, by field key. */
    values: jsonb('values').$type<Record<string, string>>().notNull().default({}),
    status: text('status').$type<ContractStatus>().notNull().default('draft'),
    /** What was sent and is signed: the merged pieces. `null` while a draft. */
    blocks: jsonb('blocks').$type<StoredContractBlock[]>(),
    contentHash: text('content_hash'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** The approved send. The executed copy goes out under it. */
    sendApprovalId: uuid('send_approval_id'),
    openUntil: timestamp('open_until', { withTimezone: true }),
    declinedAt: timestamp('declined_at', { withTimezone: true }),
    declineReason: text('decline_reason'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('contracts_studio_id_id_key').on(table.studioId, table.id),
    unique('contracts_ref_key').on(table.ref),
    check('contracts_ref_is_a_token', sql`${table.ref} ~ '^[a-f0-9]{32}$'`),
    check('contracts_title_is_not_empty', sql`length(btrim(${table.title})) > 0`),
    check('contracts_locale_is_known', sql`${table.locale} in ('de', 'en')`),
    check(
      'contracts_status_is_known',
      sql`${table.status} in ('draft', 'sent', 'signed', 'executed', 'declined', 'expired')`,
    ),
    // Everything past a draft was sent: it has its snapshot and its hash.
    check(
      'contracts_sent_has_its_snapshot',
      sql`(${table.status} = 'draft') = (${table.contentHash} is null)
          and (${table.contentHash} is null) = (${table.blocks} is null)
          and (${table.contentHash} is null) = (${table.sentAt} is null)`,
    ),
    check(
      'contracts_hash_is_sha256',
      sql`${table.contentHash} is null or ${table.contentHash} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      'contracts_decline_reason_fits',
      sql`${table.declineReason} is null or length(${table.declineReason}) <= 1000`,
    ),
    foreignKey({
      name: 'contracts_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    foreignKey({
      name: 'contracts_template_fk',
      columns: [table.studioId, table.templateId],
      foreignColumns: [contractTemplates.studioId, contractTemplates.id],
    }),
    foreignKey({
      name: 'contracts_appointment_fk',
      columns: [table.studioId, table.appointmentId],
      foreignColumns: [appointments.studioId, appointments.id],
    }),
    index('contracts_client_idx').on(table.studioId, table.clientId),
    index('contracts_open_idx').on(table.status, table.openUntil),
  ],
);

/**
 * One party's signature on a contract (ADR 0058): what it signed (the content
 * hash), how, with the words of the consent it gave, and the evidence the
 * request carried. Kept as written: the database lets nobody change it.
 */
export const contractSignatures = pgTable(
  'contract_signatures',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    contractId: uuid('contract_id').notNull(),
    party: text('party').$type<SigningParty>().notNull(),
    /** The client's name, or the studio member's, as it stood when they signed. */
    signerName: text('signer_name').notNull(),
    /** Who signed: the portal viewer for the client, the person for the studio. */
    viewerId: uuid('viewer_id'),
    userId: uuid('user_id'),
    method: text('method').$type<'drawn' | 'typed'>().notNull(),
    /** A drawn path in the 600×200 box, or the typed name. */
    mark: text('mark').notNull(),
    /** The words of the box the signer ticked, as they were shown. */
    consent: text('consent').notNull(),
    contentHash: text('content_hash').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    signedAt: timestamp('signed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('contract_signatures_studio_id_id_key').on(table.studioId, table.id),
    unique('contract_signatures_once_per_party').on(table.contractId, table.party),
    check('contract_signatures_party_is_known', sql`${table.party} in ('client', 'studio')`),
    check('contract_signatures_method_is_known', sql`${table.method} in ('drawn', 'typed')`),
    check(
      'contract_signatures_mark_fits',
      sql`length(${table.mark}) between 2 and 3000
          and (${table.method} = 'drawn' or length(${table.mark}) <= 120)`,
    ),
    check(
      'contract_signatures_signer_is_named',
      sql`(${table.party} = 'client' and ${table.viewerId} is not null and ${table.userId} is null)
          or (${table.party} = 'studio' and ${table.userId} is not null and ${table.viewerId} is null)`,
    ),
    check('contract_signatures_hash_is_sha256', sql`${table.contentHash} ~ '^[a-f0-9]{64}$'`),
    check(
      'contract_signatures_evidence_fits',
      sql`coalesce(length(${table.ipAddress}), 0) <= 64
          and coalesce(length(${table.userAgent}), 0) <= 512`,
    ),
    foreignKey({
      name: 'contract_signatures_contract_fk',
      columns: [table.studioId, table.contractId],
      foreignColumns: [contracts.studioId, contracts.id],
    }),
  ],
);

/** The executed contract's PDF (ADR 0058): made once, by the jobs app, and kept. */
export const contractFiles = pgTable(
  'contract_files',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    contractId: uuid('contract_id').notNull(),
    storageKey: text('storage_key').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('contract_files_studio_id_id_key').on(table.studioId, table.id),
    unique('contract_files_once').on(table.studioId, table.contractId),
    check('contract_files_sha256', sql`${table.sha256} ~ '^[a-f0-9]{64}$'`),
    foreignKey({
      name: 'contract_files_contract_fk',
      columns: [table.studioId, table.contractId],
      foreignColumns: [contracts.studioId, contracts.id],
    }),
  ],
);
