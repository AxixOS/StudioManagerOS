/**
 * Reads Postgres's own catalogue to prove that tenant safety holds for EVERY
 * table, including ones added later. A new table fails here until it is listed
 * in `rls-tables.ts` with its kind, its exact policies and its exact privileges.
 *
 * The kinds (migration 0003 explains each):
 *   tenant-root  the studio itself, scoped by its own id
 *   tenant       rows of the current studio only
 *   shared       tenant rows, plus platform rows that have no studio
 *   identity     who a person is; invisible inside any studio's context
 *   platform     facts about the database itself; read-only for the application
 */
import { describe, expect, it } from 'vitest';
import { asSuperuser, tenantTables } from './helpers.ts';

import { ALL, TABLES, type Kind } from './rls-tables.ts';

/** The policy each kind of table must have, and what its expression must contain. */
const OWN_POLICY: Record<Exclude<Kind, 'platform'>, { name: string; contains: string[] }> = {
  'tenant-root': { name: 'tenant_isolation', contains: ['id = ', 'current_studio_id()'] },
  tenant: { name: 'tenant_isolation', contains: ['studio_id = ', 'current_studio_id()'] },
  shared: {
    name: 'scope_isolation',
    contains: ['studio_id = ', 'studio_id IS NULL', 'current_studio_id()'],
  },
  identity: { name: 'outside_studio_context', contains: ['current_studio_id()', 'IS NULL'] },
};

/** The deliberate openings. All are read-only, and each names who it is for. */
const OPENINGS: Record<string, { roles: string; contains: string[] }> = {
  own_memberships: { roles: '{app_user}', contains: ['user_id = ', 'current_user_id()'] },
  member_studios: { roles: '{app_user}', contains: ['members', 'current_user_id()'] },
  members_of_current_studio: { roles: '{app_user}', contains: ['members', 'current_studio_id()'] },
  sweeper_sees_unsent: { roles: '{migrator}', contains: ['sent_at IS NULL'] },
  host_lookup: { roles: '{migrator}', contains: ['verified_at IS NOT NULL'] },
  // Every redirect, for the one function that answers where one address leads. It reaches
  // a studio only through a proven host, which is the policy above.
  redirect_lookup: { roles: '{migrator}', contains: ['true'] },
  // Which addresses have a public page, for the same function: a page wins over a redirect.
  live_address_lookup: { roles: '{migrator}', contains: ['published_version_id IS NOT NULL'] },
  sweeper_sees_leaving: {
    roles: '{migrator}',
    contains: ['deleted_at IS NOT NULL', "status = 'uploading'"],
  },
  // Which scheduled publications are due, for the sweep under the waiting job (ADR 0042).
  sweeper_sees_due: { roles: '{migrator}', contains: ['publish_at <= now()'] },
  // Which studios have a Google calendar to read, for the sweep that reads it (ADR 0048).
  sweeper_sees_connected: { roles: '{migrator}', contains: ['sealed_token IS NOT NULL'] },
  // Which studios switched payment reminders on, for the daily sweep (ADR 0020, ADR 0050).
  reminder_sweeper_sees_enabled: {
    roles: '{migrator}',
    contains: ['reminders_approval_id IS NOT NULL'],
  },
  // Which studio an account belongs to, for the one Stripe webhook, and which studios have one (ADR 0051).
  stripe_account_lookup: { roles: '{migrator}', contains: ['account_id IS NOT NULL'] },
  // Which studios have a gallery to remind about, or a ZIP to erase, for the daily sweep (ADR 0054).
  gallery_sweeper_sees_unreminded: {
    roles: '{migrator}',
    contains: ['sent_at IS NOT NULL', 'reminded_at IS NULL'],
  },
  zip_sweeper_sees_kept: { roles: '{migrator}', contains: ['erased_at IS NULL'] },
  // Which studio an inbound email was written to, and which have a send due (ADR 0059).
  mail_token_lookup: { roles: '{migrator}', contains: ['token_hash IS NOT NULL'] },
  inbound_slug_lookup: { roles: '{migrator}', contains: ['slug IS NOT NULL'] },
  send_sweeper_sees_unsettled: { roles: '{migrator}', contains: ['settled_at IS NULL'] },
  // Which studios have a contract to close or a questionnaire to remind about (ADR 0058).
  contract_sweeper_sees_open: { roles: '{migrator}', contains: ["'sent'"] },
  questionnaire_sweeper_sees_unreminded: {
    roles: '{migrator}',
    contains: ['answered_at IS NULL', 'reminded_at IS NULL'],
  },
  // Which studio a lab's webhook address names, and which studios have prints on the way (ADR 0055).
  lab_webhook_lookup: { roles: '{migrator}', contains: ['webhook_ref IS NOT NULL'] },
  print_sweeper_sees_open: { roles: '{migrator}', contains: ['paid', 'accepted'] },
};

/** The deliberate narrowings: what a grant allows, a restrictive policy limits to these rows. */
const NARROWINGS: Record<string, { roles: string; cmd: string; contains: string[] }> = {
  // A file's row can be deleted only after somebody decided to erase the file.
  erased_only_when_marked: {
    roles: '{app_user}',
    cmd: 'DELETE',
    contains: ['erasing_since IS NOT NULL'],
  },
};

interface Policy {
  tablename: string;
  policyname: string;
  permissive: string;
  cmd: string;
  roles: string;
  qual: string | null;
  with_check: string | null;
}

const allTables = (): Promise<string[]> =>
  asSuperuser(async (client) => {
    const result = await client.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by c.relname`,
    );
    return result.rows.map((row) => row.relname);
  });

const allPolicies = (): Promise<Policy[]> =>
  asSuperuser(async (client) => {
    const result = await client.query<Policy>(
      `select tablename, policyname, permissive, cmd, roles::text, qual, with_check from pg_policies
        where schemaname = 'public'`,
    );
    return result.rows;
  });

const ofKind = (...kinds: Kind[]): string[] =>
  Object.entries(TABLES)
    .filter(([, expected]) => kinds.includes(expected.kind))
    .map(([table]) => table)
    .sort();

describe('catalogue', () => {
  it('every table is listed here with its kind', async () => {
    expect(await allTables()).toEqual(Object.keys(TABLES).sort());
  });

  it('exactly the tenant and shared tables carry a studio_id', async () => {
    expect(await tenantTables()).toEqual(ofKind('tenant', 'shared'));
  });

  it('row-level security is enabled and forced on every table that holds rows of people or studios', async () => {
    const rows = await asSuperuser(async (client) => {
      const result = await client.query<{ relname: string; enabled: boolean; forced: boolean }>(
        `select relname, relrowsecurity as enabled, relforcerowsecurity as forced
           from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`,
      );
      return result.rows;
    });
    for (const row of rows) {
      const guarded = TABLES[row.relname]?.kind !== 'platform';
      expect(row, row.relname).toMatchObject({ enabled: guarded, forced: guarded });
    }
  });

  it("each table has its kind's policy: for app_user, all commands, checked on read and write", async () => {
    const policies = await allPolicies();
    for (const [table, expected] of Object.entries(TABLES)) {
      if (expected.kind === 'platform') continue;
      const rule = OWN_POLICY[expected.kind];
      const own = policies.filter((p) => p.tablename === table && p.policyname === rule.name);
      expect(own, `${rule.name} on ${table}`).toHaveLength(1);
      expect(own[0], table).toMatchObject({ cmd: 'ALL', roles: '{app_user}' });
      for (const expression of [own[0]?.qual, own[0]?.with_check]) {
        for (const part of rule.contains) expect(expression, `${table}: ${part}`).toContain(part);
      }
    }
  });

  it('the only other policies are the listed ones: openings that only read, and narrowings', async () => {
    const policies = await allPolicies();
    const ownNames = new Set(Object.values(OWN_POLICY).map((rule) => rule.name));
    const others = policies.filter((policy) => !ownNames.has(policy.policyname));

    const expected = Object.entries(TABLES)
      .flatMap(([table, entry]) =>
        [...(entry.openings ?? []), ...(entry.narrowings ?? [])].map((name) => `${table}.${name}`),
      )
      .sort();
    expect(others.map((p) => `${p.tablename}.${p.policyname}`).sort()).toEqual(expected);

    for (const policy of others) {
      const narrowing = NARROWINGS[policy.policyname];
      if (narrowing !== undefined) {
        // It can only take away: a restrictive policy is combined with the others by AND.
        expect(policy, policy.policyname).toMatchObject({
          permissive: 'RESTRICTIVE',
          cmd: narrowing.cmd,
          roles: narrowing.roles,
          with_check: null,
        });
        for (const part of narrowing.contains) {
          expect(policy.qual, `${policy.policyname}: ${part}`).toContain(part);
        }
        continue;
      }
      const rule = OPENINGS[policy.policyname];
      expect(rule, policy.policyname).toBeDefined();
      expect(policy, policy.policyname).toMatchObject({
        permissive: 'PERMISSIVE',
        cmd: 'SELECT',
        roles: rule?.roles,
        with_check: null,
      });
      for (const part of rule?.contains ?? []) {
        expect(policy.qual, `${policy.policyname}: ${part}`).toContain(part);
      }
    }
    // Nothing else exists that could widen access.
    const guarded = Object.values(TABLES).filter((entry) => entry.kind !== 'platform').length;
    expect(policies).toHaveLength(guarded + others.length);
  });

  it('every table with a studio_id can be referenced by (studio_id, id)', async () => {
    const withCompositeKey = await asSuperuser(async (client) => {
      const result = await client.query<{ table_name: string }>(
        `select conrelid::regclass::text as table_name from pg_constraint
          where connamespace = 'public'::regnamespace and contype in ('u', 'p')
            and (select array_agg(a.attname::text order by a.attname::text)
                   from unnest(conkey) as k(attnum)
                   join pg_attribute a on a.attrelid = conrelid and a.attnum = k.attnum)
                = array['id', 'studio_id']`,
      );
      return result.rows.map((row) => row.table_name);
    });
    for (const table of await tenantTables()) {
      expect(withCompositeKey, `unique (studio_id, id) on ${table}`).toContain(table);
    }
  });

  it('a foreign key between two tables that carry a studio always includes studio_id', async () => {
    const tenant = await tenantTables();
    const foreignKeys = await asSuperuser(async (client) => {
      const result = await client.query<{ name: string; target: string; columns: string[] }>(
        `select conname as name, confrelid::regclass::text as target,
                (select array_agg(a.attname::text)
                   from unnest(conkey) as k(attnum)
                   join pg_attribute a on a.attrelid = conrelid and a.attnum = k.attnum) as columns
           from pg_constraint
          where connamespace = 'public'::regnamespace and contype = 'f'`,
      );
      return result.rows;
    });
    const between = foreignKeys.filter((candidate) => tenant.includes(candidate.target));
    expect(between.map((key) => key.name)).toEqual(
      expect.arrayContaining([
        'audit_log_proposal_fk',
        'page_drafts_page_fk',
        'page_schedules_page_fk',
        'page_schedules_version_fk',
        'page_versions_page_fk',
        'pages_published_version_fk',
      ]),
    );
    for (const key of between) expect(key.columns, key.name).toContain('studio_id');
  });

  it('app_user holds exactly the listed table privileges', async () => {
    const privileges = [...ALL, 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    const actual = await asSuperuser(async (client) => {
      const result = await client.query<{ table_name: string; granted: string[] }>(
        `select c.relname as table_name,
                array(select p from unnest($1::text[]) as p
                       where has_table_privilege('app_user', c.oid, p) order by p) as granted
           from pg_class c
          where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`,
        [privileges],
      );
      return Object.fromEntries(result.rows.map((row) => [row.table_name, row.granted]));
    });
    const expected = Object.fromEntries(
      Object.entries(TABLES).map(([table, entry]) => [table, entry.grants]),
    );
    expect(actual).toEqual(expected);
  });

  it('where app_user cannot update a whole table, it can update exactly the listed columns', async () => {
    const actual = await asSuperuser(async (client) => {
      const result = await client.query<{ table_name: string; columns: string[] }>(
        `select c.relname as table_name,
                array_agg(a.attname::text order by a.attname::text) as columns
           from pg_class c
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
            and not has_table_privilege('app_user', c.oid, 'UPDATE')
            and has_column_privilege('app_user', c.oid, a.attnum, 'UPDATE')
          group by c.relname`,
      );
      return Object.fromEntries(result.rows.map((row) => [row.table_name, row.columns]));
    });
    const expected = Object.fromEntries(
      Object.entries(TABLES)
        .filter(([, entry]) => entry.updatable !== undefined)
        .map(([table, entry]) => [table, entry.updatable]),
    );
    expect(actual).toEqual(expected);
  });
});
