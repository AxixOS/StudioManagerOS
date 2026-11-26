/**
 * Non-negotiable 2: the schema changes only through migrations run by the pipeline.
 * The old system altered tables at server start. Here the role the application
 * connects as is not able to, so that mistake fails instead of "working".
 */
import { describe, expect, it } from 'vitest';
import { asAppUser, asSuperuser, failureOf, INSUFFICIENT_PRIVILEGE } from './helpers.ts';

const FORBIDDEN: [what: string, statement: string][] = [
  ['create a table', 'create table sneaky (id int)'],
  [
    'add a column at boot, as the old system did',
    'alter table studios add column if not exists sneaky text',
  ],
  ['drop a table', 'drop table outbox'],
  ['create an index', 'create index sneaky_idx on domains (host)'],
  ['truncate a table', 'truncate audit_log'],
  ['create a schema', 'create schema sneaky'],
  ['create a temporary table', 'create temporary table sneaky (id int)'],
  ['create a function', 'create function sneaky() returns int language sql return 1'],
  ['switch off row-level security', 'alter table domains disable row level security'],
  ['stop forcing row-level security', 'alter table domains no force row level security'],
  ['drop the tenant policy', 'drop policy tenant_isolation on domains'],
  [
    'add a policy that lets everything through',
    'create policy sneaky on domains for all to app_user using (true)',
  ],
  ['become the migrator', 'set role migrator'],
  ['call the helper that manages policies', `call enable_tenant_rls('domains')`],
  [
    'change which environment the database claims to be',
    `update platform_meta set value = 'production'`,
  ],
  ['add an environment marker', `insert into platform_meta (key, value) values ('sneaky', 'x')`],
];

describe('the application role cannot change the schema', () => {
  it.each(FORBIDDEN)('cannot %s', async (_what, statement) => {
    const failure = await asAppUser((client) => failureOf(() => client.query(statement)));
    expect(failure).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('cannot grant itself more: the attempt changes nothing', async () => {
    await asAppUser((client) =>
      failureOf(() => client.query('grant delete on audit_log to app_user')),
    );
    const canDelete = await asSuperuser(async (client) => {
      const result = await client.query<{ allowed: boolean }>(
        `select has_table_privilege('app_user', 'audit_log', 'DELETE') as allowed`,
      );
      return result.rows[0]?.allowed;
    });
    expect(canDelete).toBe(false);
  });

  it('none of the attempts left anything behind', async () => {
    const leftovers = await asSuperuser(async (client) => {
      const result = await client.query<{ name: string }>(
        `select relname as name from pg_class where relname like 'sneaky%'
         union all select nspname from pg_namespace where nspname = 'sneaky'
         union all select proname from pg_proc where proname = 'sneaky'
         union all select policyname from pg_policies where policyname = 'sneaky'
         union all select key from platform_meta where key <> 'app_env'`,
      );
      return result.rows;
    });
    expect(leftovers).toEqual([]);
  });
});
