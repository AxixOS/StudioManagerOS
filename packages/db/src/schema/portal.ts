import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { clients } from './clients.ts';
import { studios } from './studios.ts';

export const PORTAL_LINK_KINDS = [
  'asked',
  'gallery',
  'reminder',
  'contract',
  'questionnaire',
  'questionnaire-reminder',
] as const;
export type PortalLinkKind = (typeof PORTAL_LINK_KINDS)[number];

/**
 * One email address at one studio that may sign in to the studio's portal
 * (ADR 0053): a client of the studio, or a guest invited to a gallery. A
 * client of two studios is two viewers, one at each, and never a platform
 * account.
 */
export const portalViewers = pgTable(
  'portal_viewers',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    /** As it was given, to write to. */
    email: text('email').notNull(),
    /** The address in one spelling (`emailKey`): how a viewer is found. */
    emailKey: text('email_key').notNull(),
    /** The studio's client with this address, if it has one. A guest has none. */
    clientId: uuid('client_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('portal_viewers_studio_id_id_key').on(table.studioId, table.id),
    unique('portal_viewers_one_per_address').on(table.studioId, table.emailKey),
    check('portal_viewers_email_key', sql`length(${table.emailKey}) between 3 and 320`),
    foreignKey({
      name: 'portal_viewers_client_fk',
      columns: [table.studioId, table.clientId],
      foreignColumns: [clients.studioId, clients.id],
    }),
  ],
);

/**
 * One emailed way into the portal (ADR 0053). The token is made by the jobs
 * app from the row's id; only its hash is kept, once the email is on its way.
 * Each link works once, until `expires_at`.
 */
export const portalLinks = pgTable(
  'portal_links',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    viewerId: uuid('viewer_id').notNull(),
    /**
     * asked: the viewer asked for it; gallery: a gallery was sent; reminder: a gallery closes
     * soon; contract: a contract to sign; questionnaire: questions to answer, and their one reminder.
     */
    kind: text('kind').$type<PortalLinkKind>().notNull(),
    /** The portal address it lands on after signing in. */
    landing: text('landing').notNull(),
    locale: text('locale').notNull(),
    tokenHash: text('token_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('portal_links_studio_id_id_key').on(table.studioId, table.id),
    unique('portal_links_token_once').on(table.tokenHash),
    check(
      'portal_links_kind_is_known',
      sql`${table.kind} in ('asked', 'gallery', 'reminder', 'contract', 'questionnaire', 'questionnaire-reminder')`,
    ),
    check(
      'portal_links_lands_in_the_portal',
      sql`${table.landing} ~ '^/_portal(/[A-Za-z0-9/_-]*)?$'`,
    ),
    foreignKey({
      name: 'portal_links_viewer_fk',
      columns: [table.studioId, table.viewerId],
      foreignColumns: [portalViewers.studioId, portalViewers.id],
    }),
    index('portal_links_viewer_idx').on(table.studioId, table.viewerId, table.createdAt),
  ],
);

/** A browser signed in to the portal (ADR 0053). Only the hash of its cookie's token is kept. */
export const portalSessions = pgTable(
  'portal_sessions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    viewerId: uuid('viewer_id').notNull(),
    /** The link it was opened with. */
    linkId: uuid('link_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('portal_sessions_studio_id_id_key').on(table.studioId, table.id),
    unique('portal_sessions_token_once').on(table.tokenHash),
    unique('portal_sessions_one_per_link').on(table.studioId, table.linkId),
    foreignKey({
      name: 'portal_sessions_viewer_fk',
      columns: [table.studioId, table.viewerId],
      foreignColumns: [portalViewers.studioId, portalViewers.id],
    }),
    foreignKey({
      name: 'portal_sessions_link_fk',
      columns: [table.studioId, table.linkId],
      foreignColumns: [portalLinks.studioId, portalLinks.id],
    }),
  ],
);
