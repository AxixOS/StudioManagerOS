import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity.ts';
import { studios } from './studios.ts';

export const MEMBER_ROLES = ['owner', 'staff', 'assistant'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Which people work for which studio, and as what (ADR 0006). */
export const members = pgTable(
  'members',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role', { enum: MEMBER_ROLES }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('members_studio_id_id_key').on(table.studioId, table.id),
    unique('members_one_per_person').on(table.studioId, table.userId),
    check('members_role_is_known', sql`${table.role} in ('owner', 'staff', 'assistant')`),
    index('members_user_idx').on(table.userId),
  ],
);

export const INVITATION_STATUSES = ['pending', 'accepted', 'revoked'] as const;

/**
 * An invitation to join a studio. It carries no secret: the link names the
 * invitation, and only someone signed in with the invited address can accept it.
 */
export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    studioId: uuid('studio_id')
      .notNull()
      .references(() => studios.id),
    email: text('email').notNull(),
    role: text('role', { enum: MEMBER_ROLES }).notNull(),
    status: text('status', { enum: INVITATION_STATUSES }).notNull().default('pending'),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** Set by the jobs app once the email has left. */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: uuid('accepted_by').references(() => users.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    unique('invitations_studio_id_id_key').on(table.studioId, table.id),
    check('invitations_email_is_lowercase', sql`${table.email} = lower(${table.email})`),
    check('invitations_role_is_known', sql`${table.role} in ('owner', 'staff', 'assistant')`),
    check(
      'invitations_status_is_known',
      sql`${table.status} in ('pending', 'accepted', 'revoked')`,
    ),
    uniqueIndex('invitations_one_pending_per_address')
      .on(table.studioId, table.email)
      .where(sql`${table.status} = 'pending'`),
  ],
);
