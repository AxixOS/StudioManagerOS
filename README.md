# StudioManagerOS

**Your studio. Your data. Your AI.**

StudioManagerOS is an open-source platform for professional photographers to run their whole studio from one place: the public website, enquiries and clients, bookings, quotes and invoices, payments, vouchers, contracts, client galleries and print sales. It is built to be used from the browser, and from AI assistants: Claude and ChatGPT can work with a studio through its own MCP server, under the same permissions and approvals as a person.

Run it on your own server for free, or let a hosted service run it for you.

> **Status:** pre-release. The platform is feature-complete for its first edition and fully tested; its licence is being chosen and will be in this repository before the first public release.

## What a studio gets

- **A website from blocks**: a page editor with autosave and versions, landing pages, a blog with scheduled publishing, redirects for addresses that moved, search-engine data, legal pages from the studio's own facts, and accessibility and speed budgets checked on every change.
- **Onboarding from the website a studio already has**: its pages are read, its services and prices found, and a draft site written for the studio to check.
- **Enquiries, clients and companies**, with spam rules, duplicates found and merged, and imports from a file.
- **A calendar and online booking**: booking types, free times on the studio's clock, a booking page, and the busy times of a connected Google Calendar.
- **Quotes, invoices and credit notes** with gap-free numbers, the tax rules of German-speaking countries, PDFs, payment reminders and an accounting export.
- **Payments by card** through Stripe Connect, refunds and receipts.
- **Vouchers and coupons**: a voucher shop, gift vouchers by email, redemption against an invoice.
- **A client portal**: galleries with favourites and selections, proofs with watermarks, downloads, contracts to sign, questionnaires, and prints ordered from a gallery.
- **Email**: templates, sequences, replies filed to the client, tasks and automations.
- **Reports** for the month and the year, an export of all of the studio's data, and a client's data exported or erased on request.
- **AI that works for the studio, not instead of it**: an assistant in the app, writing for pages and the blog, and two MCP servers, one for the studio and one for its public site. A model reads freely; anything it would change, send or charge is a proposal a person approves in the app.
- **German and English**, in the admin and on the site.

## How it is built

- One command layer: every business action is a command with a permission, an input checked at the boundary, an audit entry, and, where it sends, charges, publishes or deletes, a proposal a person approves. The admin, the public site, the jobs, the assistant and the MCP servers all call the same commands.
- Multi-tenant from the first table: every row belongs to one studio, and Postgres row-level security keeps studios apart.
- Side effects (email, images, PDFs, payments, calendar reads) run as retried, idempotent jobs, never inside a request.
- Money in integer minor units; an issued invoice never changes; a correction is a credit note.

More in [docs/architecture.md](docs/architecture.md).

## Run it

- **Try it on your machine** with Docker: see [docs/self-hosting.md](docs/self-hosting.md#try-it).
- **Run it for a studio** on your own server: [docs/self-hosting.md](docs/self-hosting.md).
- **Develop it**: Node 26 and pnpm, no Docker needed; see [docs/development.md](docs/development.md).

## Security

Please report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## Licences

StudioManagerOS is free software under the GNU Affero General Public License, version 3 only ([LICENSE](LICENSE)). Copyright © 2026 AxixOS. If you run a changed copy as a service for others, its users are entitled to its source. AxixOS, as the copyright holder, can also grant a commercial licence.

Every third-party package it uses, and the services the self-hosted stack runs, are listed in [docs/third-party-licences.md](docs/third-party-licences.md).
