import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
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
import { clients } from './clients.ts';
import { leadSources } from './offer.ts';
import { studios } from './studios.ts';

/** Which form a lead came through: a booking is an enquiry too (ADR 0047). `manual`: a person typed it in. */
/** `assistant`: a customer's AI assistant asked for a time through the studio's public MCP server (ADR 0057). */
export const LEAD_FORMS = ['contact', 'waiting-list', 'booking', 'manual', 'assistant'] as const;
export type LeadForm = (typeof LEAD_FORMS)[number];

/** new → contacted → converted. Archived is how a lead is put away. */
export const LEAD_STATUSES = ['new', 'contacted', 'converted', 'archived'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_BLOCK_KINDS = ['email', 'domain', 'word'] as const;
export type LeadBlockKind = (typeof LEAD_BLOCK_KINDS)[number];

/** The campaign tags of the page a form was sent from. Only what the address said. */
export interface LeadCampaign {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
}

/**
 * An enquiry: somebody who wrote to the studio through its site, or whom a
 * person typed in (ADR 0045). It becomes a client when the studio converts it.
 */
export const leads = pgTable(
  'leads',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    form: text('form').$type<LeadForm>().notNull(),
    status: text('status').$type<LeadStatus>().notNull().default('new'),
    /** Two signals of spam met. Kept out of the new leads until a person says otherwise. */
    suspect: boolean('suspect').notNull().default(false),
    name: text('name').notNull(),
    email: text('email').notNull(),
    emailKey: text('email_key').notNull(),
    phone: text('phone'),
    companyName: text('company_name'),
    message: text('message'),
    /** The day a waiting-list enquiry would like, as the visitor chose it. */
    preferredDate: date('preferred_date', { mode: 'string' }),
    /** The address of the page the form was sent from. */
    pagePath: text('page_path'),
    /**
     * A time asked for and not yet booked: the studio books it, or not (ADR 0057).
     * The type is named by its id without a key, because a type may be removed
     * before the request is answered; booking it checks the type is still there.
     */
    requestedStart: timestamp('requested_start', { withTimezone: true }),
    requestedTypeId: uuid('requested_type_id'),
    campaign: jsonb('campaign').$type<LeadCampaign>(),
    leadSourceId: uuid('lead_source_id'),
    clientId: uuid('client_id'),
    /** visitor | user */
    createdByType: text('created_by_type').notNull(),
    createdById: text('created_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    convertedAt: timestamp('converted_at', { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('leads_studio_id_id_key').on(table.studioId, table.id),
    check(
      'leads_form_is_known',
      sql`${table.form} in ('contact', 'waiting-list', 'booking', 'manual', 'assistant')`,
    ),
    check(
      'leads_status_is_known',
      sql`${table.status} in ('new', 'contacted', 'converted', 'archived')`,
    ),
    check('leads_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    // A requested time names its type, and a type is named only with a time.
    check(
      'leads_request_names_its_type',
      sql`(${table.requestedStart} is null) = (${table.requestedTypeId} is null)`,
    ),
    check('leads_email_is_not_empty', sql`length(btrim(${table.email})) > 0`),
    // A converted lead names the client it became, and only a converted one does.
    check(
      'leads_converted_names_its_client',
      sql`(${table.status} = 'converted') = (${table.clientId} is not null and ${table.convertedAt} is not null)`,
    ),
    foreignKey({
      name: 'leads_lead_source_fk',
      columns: [table.studioId, table.leadSourceId],
      foreignColumns: [leadSources.studioId, leadSources.id],
    }),
    foreignKey({
      name: 'leads_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    index('leads_list_idx').on(table.studioId, table.status, table.createdAt),
    index('leads_email_key_idx').on(table.studioId, table.emailKey, table.createdAt),
  ],
);

/** What a studio never wants to hear from again: an address, a domain or a word. */
export const leadBlocks = pgTable(
  'lead_blocks',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    kind: text('kind').$type<LeadBlockKind>().notNull(),
    /** Lower case, as it is compared. */
    value: text('value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('lead_blocks_studio_id_id_key').on(table.studioId, table.id),
    unique('lead_blocks_once').on(table.studioId, table.kind, table.value),
    check('lead_blocks_kind_is_known', sql`${table.kind} in ('email', 'domain', 'word')`),
    check('lead_blocks_value_is_lower_case', sql`${table.value} = lower(btrim(${table.value}))`),
    check('lead_blocks_value_is_not_empty', sql`length(${table.value}) > 0`),
  ],
);

/**
 * One form handed in, counted for the limit per sender (ADR 0045). The sender
 * is a keyed hash of the network address that changes every day; a row is
 * removed after a day. Nothing here says who the sender was.
 */
export const formSends = pgTable(
  'form_sends',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    sender: text('sender').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('form_sends_studio_id_id_key').on(table.studioId, table.id),
    index('form_sends_sender_idx').on(table.studioId, table.sender, table.sentAt),
  ],
);
