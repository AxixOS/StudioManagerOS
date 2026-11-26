# Security

StudioManagerOS holds studios' clients, their invoices and their photographs, so a report of a weakness is welcome and is treated as urgent.

## Reporting a vulnerability

- Report it privately through GitHub's **"Report a vulnerability"** button on this repository (Security → Advisories). Please do not open a public issue.
- Say what an attacker can do, and how to reproduce it. A proof of concept against your own installation is enough; never test against a studio you do not run.
- You get an answer within five working days, and a fix, or a plan for one, as soon as it is understood.

## What is in scope

- the platform's code in this repository: the web app, the jobs app, the MCP servers and the packages
- the self-hosted stack in `deploy/self-host/`

## How the platform protects data

- Every studio's rows are kept apart by Postgres row-level security, and tests try to break that on every change.
- Anything that sends, charges, publishes or deletes is a proposal a person approves; no AI and no MCP client can approve one.
- Secrets live in the environment, are checked at start, and are never written to a log.
- Clients' photographs are served at addresses signed for a short time; uploaded files are named by random keys, never by their ids.
