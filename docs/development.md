# Developing StudioManagerOS

No Docker and no installed database are needed: the tests and the local stack run Postgres 18 from the `embedded-postgres` package, a small S3-compatible store written for the platform, Mailpit for email, and the Inngest dev server for jobs.

## Set up

- **Node 26** (with `fnm`, `nvm` or your system's installer) and **pnpm 12** through Corepack: `npm install -g corepack@0.36.0 && corepack enable`
- **Mailpit** on the `PATH` (`brew install mailpit`, `winget install axllent.mailpit`, or a release binary)
- **Google Chrome**, for the smoke suite (Playwright drives the installed Chrome)

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts everything, with data kept in `.local/`:

| Address | What |
|---|---|
| http://localhost:3000 | the admin |
| http://atelier-nord.localhost:3000 and http://harbour-light.localhost:3000 | two demo studios' sites |
| http://localhost:8025 | Mailpit: every email |
| http://localhost:8288 | the Inngest dev server: every job run |

Sign in as a demo owner (`owner@atelier-nord.example` or `owner@harbour-light.example`): ask for a link at http://localhost:3000/sign-in and open it in Mailpit.

No model is called on a developer's machine or in the tests: the AI features use a stand-in that answers by fixed rules. A real run needs `AI_MODEL=anthropic` and `ANTHROPIC_API_KEY` in a root `.env.local`, which is never committed.

## Check

```sh
pnpm verify
```

Lint, types, the unit and integration tests, formatting, a production build and the Playwright smoke suite, as CI runs them on every push. `pnpm smoke` runs the smoke suite alone; `pnpm format` formats.

## Where things are

```
apps/web/              the admin, the studios' public sites and the MCP servers (Next.js)
apps/jobs/             every side effect: Inngest functions and webhook receivers (Hono)
packages/core/         the command layer and the domain of each feature
packages/db/           the schema, migrations, row-level security and queries (Drizzle)
packages/site-blocks/  the one renderer of public pages
packages/documents/    invoices, quotes, vouchers and contracts, on screen and as PDF
packages/ai/           model access: purposes, prompts, schemas, metering, evals
packages/email/        email templates and transports
packages/storage/      the one adapter for object storage, and the local store
packages/config/       the environment's schema and guard, shared settings
tests/smoke/           one Playwright spec per feature
deploy/self-host/      the Docker Compose stack
migration/example/     an invented old website, for the migration tests
```

## Rules the code keeps

- Every business action is a command in `packages/core/<feature>/commands/`, with a zod input, a permission, an effect and an audit entry. The screens, the jobs and the AI doors call commands and hold no business logic.
- Every tenant table has `studio_id`, row-level security forced on, and is read inside `withStudio()`.
- The schema changes only through migrations in `packages/db/migrations/`.
- Side effects run only as Inngest functions in `apps/jobs`, each with retries and an idempotency key.
- Money is integer minor units with its currency.
- Every feature has a smoke test of its main path in `tests/smoke/<feature>.spec.ts`.
- Files stay under 400 lines; the lint says so.
- The interface's words live in each feature's `messages/{de,en}.json`; German addresses the reader as "du".
