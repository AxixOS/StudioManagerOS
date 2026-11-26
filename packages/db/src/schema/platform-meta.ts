import { pgTable, text } from 'drizzle-orm/pg-core';

/**
 * Facts about this database itself, written when an environment is provisioned.
 *
 * The row `app_env` says which environment the database belongs to. The
 * application refuses to use a database whose `app_env` differs from its own,
 * so a preview deployment pointed at the production database cannot run.
 * The application role can read this table and nothing else.
 */
export const platformMeta = pgTable('platform_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
