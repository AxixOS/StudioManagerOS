import { sql } from 'drizzle-orm';
import {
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
import { leads } from './leads.ts';
import { studios } from './studios.ts';

/** A step of a sequence as kept (ADR 0059); its key is made once and never changes. */
export type StoredStep = {
  key: string;
  templateId: string;
  amount: number;
  unit: 'minutes' | 'hours' | 'days';
  anchor: 'after-trigger' | 'before-session' | 'after-session';
};
export type DnsRecord = { type: string; name: string; value: string; status: string };

/** A studio's email template (ADR 0059): a subject and paragraphs in one language. Archived, never deleted. */
export const emailTemplates = pgTable(
  'email_templates',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    locale: text('locale').notNull(),
    kind: text('kind').$type<'service' | 'marketing'>().notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('email_templates_studio_id_id_key').on(table.studioId, table.id),
    check('email_templates_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check('email_templates_locale_is_known', sql`${table.locale} in ('de', 'en')`),
    check('email_templates_kind_is_known', sql`${table.kind} in ('service', 'marketing')`),
    check(
      'email_templates_fit',
      sql`length(btrim(${table.subject})) between 1 and 200 and length(${table.body}) <= 20000`,
    ),
  ],
);

/**
 * A sequence (ADR 0059): one trigger and its steps. `enabled_approval_id` is
 * the standing approval every step is sent under; changing the steps clears it.
 */
export const sequences = pgTable(
  'sequences',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    name: text('name').notNull(),
    trigger: text('trigger').$type<'booking-confirmed' | 'enquiry-received'>().notNull(),
    steps: jsonb('steps').$type<StoredStep[]>().notNull().default([]),
    enabledApprovalId: uuid('enabled_approval_id'),
    enabledAt: timestamp('enabled_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('sequences_studio_id_id_key').on(table.studioId, table.id),
    check('sequences_name_is_not_empty', sql`length(btrim(${table.name})) > 0`),
    check(
      'sequences_trigger_is_known',
      sql`${table.trigger} in ('booking-confirmed', 'enquiry-received')`,
    ),
    check(
      'sequences_enabled_has_its_approval',
      sql`(${table.enabledApprovalId} is null) = (${table.enabledAt} is null)`,
    ),
  ],
);

/** One client (or enquiry) in one sequence, from one trigger: enrolled once per trigger. */
export const sequenceEnrollments = pgTable(
  'sequence_enrollments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    sequenceId: uuid('sequence_id').notNull(),
    clientId: uuid('client_id'),
    leadId: uuid('lead_id'),
    appointmentId: uuid('appointment_id'),
    /** What enrolled it: `booking:<id>` or `lead:<id>`. */
    triggerKey: text('trigger_key').notNull(),
    triggeredAt: timestamp('triggered_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('sequence_enrollments_studio_id_id_key').on(table.studioId, table.id),
    unique('sequence_enrollments_once').on(table.studioId, table.sequenceId, table.triggerKey),
    check(
      'sequence_enrollments_someone',
      sql`${table.clientId} is not null or ${table.leadId} is not null`,
    ),
    foreignKey({
      name: 'sequence_enrollments_sequence_fk',
      columns: [table.studioId, table.sequenceId],
      foreignColumns: [sequences.studioId, sequences.id],
    }),
    foreignKey({
      name: 'sequence_enrollments_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    foreignKey({
      name: 'sequence_enrollments_lead_fk',
      columns: [table.studioId, table.leadId],
      foreignColumns: [leads.studioId, leads.id],
    }),
    foreignKey({
      name: 'sequence_enrollments_appointment_fk',
      columns: [table.studioId, table.appointmentId],
      foreignColumns: [appointments.studioId, appointments.id],
    }),
  ],
);

/** One step of one enrollment: due at a moment, delivered once, with its outcome as a code. */
export const sequenceSends = pgTable(
  'sequence_sends',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    enrollmentId: uuid('enrollment_id').notNull(),
    stepKey: text('step_key').notNull(),
    templateId: uuid('template_id').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    outcome: text('outcome'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    unsubscribeTokenHash: text('unsubscribe_token_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('sequence_sends_studio_id_id_key').on(table.studioId, table.id),
    unique('sequence_sends_once_per_step').on(table.studioId, table.enrollmentId, table.stepKey),
    unique('sequence_sends_unsubscribe_token').on(table.unsubscribeTokenHash),
    check(
      'sequence_sends_settled_has_its_outcome',
      sql`(${table.outcome} is null) = (${table.settledAt} is null)`,
    ),
    foreignKey({
      name: 'sequence_sends_enrollment_fk',
      columns: [table.studioId, table.enrollmentId],
      foreignColumns: [sequenceEnrollments.studioId, sequenceEnrollments.id],
    }),
    foreignKey({
      name: 'sequence_sends_template_fk',
      columns: [table.studioId, table.templateId],
      foreignColumns: [emailTemplates.studioId, emailTemplates.id],
    }),
    index('sequence_sends_due_idx').on(table.dueAt),
  ],
);

/** The hash of the token in the reply address of a studio's email to one client. */
export const mailAddresses = pgTable(
  'mail_addresses',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    clientId: uuid('client_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('mail_addresses_studio_id_id_key').on(table.studioId, table.id),
    unique('mail_addresses_one_per_client').on(table.studioId, table.clientId),
    unique('mail_addresses_token_once').on(table.tokenHash),
    foreignKey({
      name: 'mail_addresses_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
  ],
);

/** One email in a client's thread, sent or received; a received one is kept once. */
export const clientMessages = pgTable(
  'client_messages',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** `null` for a received email nobody could be found for: it waits in the inbox. */
    clientId: uuid('client_id'),
    direction: text('direction').$type<'in' | 'out'>().notNull(),
    fromAddress: text('from_address').notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject').notNull(),
    text: text('text').notNull(),
    /** The provider's id of a received email: the same email is kept once. */
    providerId: text('provider_id'),
    sendId: uuid('send_id'),
    at: timestamp('at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('client_messages_studio_id_id_key').on(table.studioId, table.id),
    unique('client_messages_received_once').on(table.studioId, table.providerId),
    check('client_messages_direction_is_known', sql`${table.direction} in ('in', 'out')`),
    check(
      'client_messages_fit',
      sql`length(${table.subject}) <= 500 and length(${table.text}) <= 100000`,
    ),
    foreignKey({
      name: 'client_messages_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
    index('client_messages_client_idx').on(table.studioId, table.clientId, table.at),
  ],
);

/** A studio's own sending domain at the email provider (ADR 0059): one per studio. */
export const sendingDomains = pgTable(
  'sending_domains',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    domain: text('domain').notNull(),
    providerId: text('provider_id'),
    status: text('status').$type<'requested' | 'pending' | 'verified' | 'failed'>().notNull(),
    records: jsonb('records').$type<DnsRecord[]>().notNull().default([]),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('sending_domains_studio_id_id_key').on(table.studioId, table.id),
    unique('sending_domains_one_per_studio').on(table.studioId),
    unique('sending_domains_domain_once').on(table.domain),
    check(
      'sending_domains_status_is_known',
      sql`${table.status} in ('requested', 'pending', 'verified', 'failed')`,
    ),
    check(
      'sending_domains_domain_is_one',
      sql`${table.domain} ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$'`,
    ),
  ],
);
