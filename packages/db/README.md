# @studio/db

The only package that talks to Postgres (ADR 0004, ADR 0005).

## What the application gets

```ts
const db = connectDatabase({ url, environment });
await db.withStudio(studioId, (tx) => tx.select().from(schema.domains));
```

Tenant data is reached through `withStudio` and nothing else. It opens a transaction, sets the studio for that transaction only, and row-level security limits every statement to that studio's rows. No studio means no studio's rows.

Queries live in `src/queries/`, one module per feature. Each function takes the transaction it runs in, so the caller chooses the scope and Postgres enforces it. No other package imports the ORM or the driver (lint).

## Four kinds of table

Every table is one of these. `test/rls-catalogue.test.ts` lists each table with its kind, its exact policies and its exact privileges, and fails for a table it does not know.

| Kind | Holds | Who sees a row | Made with |
|---|---|---|---|
| tenant | a studio's data (`studio_id` is required) | that studio's transactions only | `enable_tenant_rls` |
| shared | studio rows, plus platform rows whose `studio_id` is NULL (`outbox`, `audit_log`, `sandbox_messages`) | a studio sees its own rows; a transaction with no studio sees only the platform rows | `enable_shared_rls` |
| identity | who a person is: accounts, sessions, sign-in tokens, passkeys | only transactions with **no** studio, so code running for a studio can never read a session or a token | `enable_identity_rls` |
| platform | facts about the database itself (`platform_meta`) | read-only for the application | a plain `GRANT SELECT` |

Three read-only openings exist on top for the application, each named in the catalogue test:

- a person sees their own memberships (`own_memberships`) and the studios those belong to (`member_studios`); `membershipsOf()` uses both
- a studio sees the accounts of its own members (`members_of_current_studio`), for the team page

Five more are for the table owner only, so that the four functions below can read what they need (`sweeper_sees_unsent`, `host_lookup`, `sweeper_sees_leaving`, `redirect_lookup`, `live_address_lookup`).

One policy takes away instead of opening, and the catalogue test lists it as a narrowing: `erased_only_when_marked` lets the application delete a file's row only after the file was marked for erasure (ADR 0035).

## The platform scope

`withPlatform` opens a transaction with no studio. It sees identity tables and platform rows, and no studio's data. Lint allows it in the auth, email and kernel code only; a feature never calls it.

Five questions are asked before a studio is known, and each is one narrow method:

- `membershipsOf(userId)`: which studios a signed-in person works for
- `pendingOutboxScopes(seconds)`: which studios have events that were never handed to the job system
- `siteForHost(host)`: which studio's public site answers on one exact host name. It cannot list hosts, and a domain nobody has proven does not answer.
- `assetsDueScopes(moments)`: which studios have files whose time is up (removed a week ago, never arrived, or not erased a day after they should have been). Studio ids and nothing else.

- `redirectFor(host, address)`: where one exact address on one exact host leads now, if it leads elsewhere on that site (ADR 0038). It cannot list redirects, and it leaves out a redirect from an address where a page is public: the page wins. It is the one question the proxy asks.

The last four call the only `SECURITY DEFINER` functions in the schema. `test/rights-catalogue.test.ts` pins all four, with what they take and what they return.

## Rows that cannot change

Where a row must stay as it was written, the application role has no table-wide `UPDATE`, only named columns:

- `proposals`: only the decision columns. The command, its input, the hash and the preview are fixed, so what a person approves is exactly what was stored (ADR 0020).
- `outbox`: only `sent_at`. An event is never edited.
- `studios`: everything but the slug. `invitations`: only its status columns.
- `pages`: its place in the menu, which version is live, and its address. Its kind and its language are fixed. Its address may change, but for a page that was ever public the database refuses the change unless a redirect from the old address exists in the same transaction (a trigger, ADR 0038), so a live address cannot silently disappear. The moment a page first went public is set once.
- `redirects`: only where one leads, which follows a page that moves again. Where it starts is fixed.
- `assets`: what happens to a file after its upload began (its state, what the image pipeline measured and made, its description, whether it was removed). Its public name, its place in storage and what it was announced as are fixed. Its row can be deleted only after it was marked for erasure (`erasing_since`), which only a removed file can be.
- `audit_log`, `members`, `sandbox_messages`, `page_versions`: nothing at all. Publishing an older version is the undo.

One table is the opposite on purpose: `page_drafts` holds what somebody is typing into a page, is rewritten every few seconds and deleted once a version was cut from it (ADR 0037). Which page a row belongs to is still fixed.

## Two roles, created once per environment

Roles are created by an operator before the first migration. They are not in migrations, because their passwords are secrets.

| Role | Used by | Can |
|---|---|---|
| `migrator` | the deploy pipeline (`pnpm db:migrate`) | change the schema; it owns the database |
| `app_user` | the web app and the jobs app | read and write rows inside a studio's context; nothing else |

To provision a new environment:

1. Create both roles with login passwords.
2. Create the database with `migrator` as its owner.
3. Run `pnpm db:migrate` with `APP_ENV` and `DATABASE_MIGRATOR_URL` set.

Step 3 applies the migrations and marks the database with its environment. `src/local/postgres.ts` does the same three steps for the local Postgres.

## The environment marker

`platform_meta.app_env` says which environment a database belongs to. It is written once, by the first migration run.

- The application refuses to use a database whose marker differs from its own `APP_ENV`.
- `pnpm db:migrate` refuses to touch a database marked for another environment.

So a preview deployment pointed at the production database cannot run, and preview databases must be created from seeded fixtures, never copied from production.

## Rules the database enforces by itself

Two triggers, listed by name in `test/rights-catalogue.test.ts`, so a new one is a decision somebody wrote down:

- `pages_address_leaves_a_redirect`: see `pages` above.
- `pages_first_time_stays`: the moment a page first went public cannot be changed.

## Changing rows in a migration

Row-level security is forced on every tenant table for its owner too, and the owner has no policy, so an `UPDATE` in a migration sees no row. Migration 0014 shows the way: lift the forcing for the one statement (`NO FORCE ROW LEVEL SECURITY`), and put it back in the next. Migrations run in one transaction, so a failure in between undoes the lifting as well.

## Adding a table

1. Add it under `src/schema/` with a `studio_id` column and `unique (studio_id, id)`. A foreign key to another table that carries a studio must include `studio_id`.
2. Run `pnpm db:generate --name <what_it_adds>`. Read the SQL: a new `NOT NULL` column on a table that already has rows needs a default for them.
3. Add a custom migration (`pnpm db:generate --custom --name <name>`) that calls `enable_tenant_rls('<table>')` and grants `app_user` exactly what it needs, column by column where the row must not change.
4. Add the table to `TABLES` in `test/rls-catalogue.test.ts`, an insert attempt to `test/tenancy-isolation.test.ts`, and rows for both demo studios to `test/fixture.ts`.
5. Put its queries in `src/queries/<feature>.ts`.

The catalogue and isolation tests fail until the first four are done.

## Local Postgres

Tests and `pnpm dev` run a real Postgres 18 from the `embedded-postgres` package: no Docker and no install. Its fixed credentials in `@studio/config` are not secrets. It listens on 127.0.0.1 and holds only the two invented demo studios, their three invented people and their demo sites (`src/local/seed.ts`, `src/local/demo-site/`). The demo pages are plain data here, because this package cannot see the block vocabulary; a test in `packages/core` reads every one of them through the real schemas.
