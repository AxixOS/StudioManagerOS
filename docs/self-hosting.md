# Self-hosting StudioManagerOS

StudioManagerOS runs on one server with Docker Compose: the web app, the jobs app, Postgres, an object store for photographs, the Inngest server for background jobs, and Caddy in front for HTTPS. Everything is in [`deploy/self-host/`](../deploy/self-host/).

## Try it

On any machine with Docker (Docker Desktop on Windows or macOS):

```sh
docker compose -f deploy/self-host/compose.trial.yaml up --build
```

The first build takes a few minutes. When the stack is up:

1. Open **http://app.localhost:8080** and ask for a sign-in link with any email address.
2. Open **http://localhost:8025** (Mailpit, which catches every email of the trial) and follow the link.
3. Create your studio. Its public site is at **http://&lt;your-studio-address&gt;.localhost:8080**.

The trial runs as `development`: its passwords are fixed, its email never leaves the machine, and the AI is a stand-in that answers by fixed rules. Nothing in it is fit for real clients. `docker compose -f deploy/self-host/compose.trial.yaml down -v` removes it with its data.

To check a trial stack from a script (what the project's own tests do), run `pnpm install` once, then `node deploy/self-host/check.mjs` while it is up. It needs Node 26 and Chrome, and saves a screenshot of the page it stopped on.

## Run it for a studio

**You need:**

- a server with Docker, 2 CPUs and 4 GB of memory or more, and disk for the photographs
- three host names pointing at it, for example `app.example.com` (the admin), `files.example.com` (photographs) and the studio's site, `studio.example.com`
- an account with [Resend](https://resend.com) for email, and the studio's sending domain verified there
- an [Anthropic API key](https://console.anthropic.com) for the AI features (onboarding, the assistant, writing)
- optionally a Stripe account for card payments, a Google Cloud client for calendar reading, and a WHCC account for prints (US)

**Install:**

1. Copy `deploy/self-host/env.template` to `deploy/self-host/.env` and fill in every value. Generate the secrets with `openssl rand -hex 32`. The file is read by Docker Compose and never leaves the server.
2. `docker compose -f deploy/self-host/compose.yaml up -d --build`
3. Open `https://app.example.com`, sign in by email, and create the studio.

The platform checks its configuration when it starts and refuses to start with a missing or unsafe value; `docker compose -f deploy/self-host/compose.yaml logs web jobs` says which.

**What runs, and where your data is:**

| Service | What it does | Data |
|---|---|---|
| `web` | the admin, the studios' sites, the MCP servers | none |
| `jobs` | email, images, PDFs, payments, calendar reads, AI calls | none |
| `migrate` | brings the database to the release's schema, then stops | none |
| `postgres` | the platform's database and the job server's | volume `postgres` |
| `store` | the photographs and documents (S3-compatible) | volume `files` |
| `inngest` | runs the jobs, retries what fails | in Postgres |
| `caddy` | HTTPS for every host, with certificates from Let's Encrypt | volume `caddy` |

**Instead of the built-in store** you can use any S3-compatible service (Cloudflare R2, Backblaze B2, AWS S3): set the `STORAGE_*` values to it and leave the `store` service out. The built-in store keeps files on one server's disk; a service with its own redundancy is the better choice once the photographs matter.

## Back up

- **The database**: `docker compose -f deploy/self-host/compose.yaml exec postgres pg_dump -U postgres studio > studio.sql`, daily, kept off the server.
- **The photographs**: the `files` volume, or the bucket of your S3 service.
- A studio can also download all of its data from the app (Setup → Studio Data).

## Upgrade

```sh
git pull
docker compose -f deploy/self-host/compose.yaml up -d --build
```

The `migrate` service brings the database forward before the applications start. Migrations only ever move forward; take a backup first.
