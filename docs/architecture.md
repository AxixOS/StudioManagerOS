# How StudioManagerOS is built

## One command layer, many doors

Every business action is a **command**: a name, a zod input, a permission, an effect (`read`, `draft`, `write`, `send`, `charge`, `issue`, `publish`, `delete`), a handler and an audit entry. Commands are run only through the kernel, which checks the input, the actor's permission and the studio, opens the transaction, writes the audit entry and hands events to the outbox.

The doors that call commands:

- the **admin** (server actions in the web app), as a signed-in member
- the **public site**, as a visitor: reads of what is live, and one kind of write, a form
- the **client portal**, as a client, for what is theirs
- the **jobs app**, as the system, for side effects
- the **assistant** in the admin, and the **MCP servers**, as an AI acting for a person

A command whose effect sends, charges, issues, publishes or deletes does not run when an AI or a member asks for it: it becomes a **proposal**, with its facts, which a person approves in the app. Approving is never a command or a tool, so no model can approve anything. Which commands an AI door may call is decided per command and defaults to none.

## Tenancy

Studios are rows. Every tenant table carries `studio_id`, foreign keys between tenant tables include it, and Postgres row-level security is enabled and forced on each of them: the application connects as a role that sees one studio's rows at a time and cannot change the schema. Isolation tests try to read and write across studios on every change.

## Side effects

Email, image processing, PDFs, payments, calendar reads, AI calls, scheduled publishing and reminders run as **Inngest functions** in `apps/jobs`, started by events the kernel writes to an outbox in the same transaction as the change. Each function has retries and an idempotency key. Nothing sends or charges inside a web request, and outside production the environment guard keeps every side effect in a sandbox (email to Mailpit or a table, Stripe in test mode, the print lab's stand-in).

## Public pages

A page is a list of typed blocks, drawn by one renderer (`packages/site-blocks`) into a plain HTML document with no framework script. Accessibility (axe, WCAG 2.2 AA) and speed (Lighthouse budgets on a simulated phone) are checked on every run.

## Documents and money

Amounts are integer minor units with their currency. An issued invoice is an immutable snapshot with a gap-free number; a correction is a credit note. One component draws each document on screen and as the PDF.

## AI

Every model call goes through `packages/ai`: it names its purpose and who pays, is metered, and its answer is checked against a schema. Written copy is held to a guard that refuses invented numbers, claims and testimonials. What a model writes is a draft a person applies, and can undo.

## Files

Only `packages/storage` speaks the S3 API, and only the jobs app reads or writes a file's bytes; the web app signs upload and download addresses. A file's key is made from ids, and anything public uses a random name, never an id.
