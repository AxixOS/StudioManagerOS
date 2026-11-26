# @studio/core

Every business action of the product, as one typed command each (ADR 0020, ADR 0027). The admin, the jobs, the public site, and later the assistant and the MCP servers all call these same commands. None of them holds a business rule of its own.

## What a command is

```ts
export const memberInvite = defineCommand({
  name: 'member.invite',
  summary: 'Invite a colleague to the studio by email.',
  input: z.strictObject({ email: emailSchema, role: roleSchema }),
  output: invitationDto,
  permission: 'members:invite',
  effect: 'send', // read | draft | write | send | charge | delete | publish | issue
  category: 'accounts', // closed to every AI door
  async preview(ctx, input) { … }, // what a person sees before approving
  async handler(ctx, input) { … }, // runs in one studio transaction
});
```

`ctx` gives the handler the studio id, the actor, one studio transaction (`ctx.tx`), the time, `ctx.emit()` to queue an event for the jobs app, and `ctx.entity()` to name what it acted on for the audit entry.

## The only way to run one

```ts
const result = await kernel.run(commands.member.invite, input, actor);
// { status: 'done', output } or { status: 'proposed', proposal }
```

The kernel validates the input, decides (run, propose or refuse), runs the handler together with its audit entry and its outbox events in one transaction, validates the output, and hands the events to the job system after the commit.

A command whose effect is `send`, `charge`, `delete`, `publish` or `issue` never runs on its own. It is stored as a proposal, and `kernel.approve(proposalId, actor)` runs it once a person approves. Approving is not a command: only a signed-in person in the admin can reach it.

## Adding a command

1. Put pure rules in `src/<feature>/domain/` with a unit test next to them. Nothing there may touch the database (lint).
2. Put queries in `packages/db/src/queries/<feature>.ts`. This package never imports the ORM.
3. Write the command in `src/<feature>/commands/<name>.ts`. Throw `CommandError(code, reason)` to refuse; never write a sentence for a person here.
4. List it in `src/commands.ts`, and give its permission to the roles that need it in `src/auth/permissions.ts`.
5. Add it to the list in `test/catalogue.test.ts`, and test it against Postgres in `test/`.

If it emits an event, declare the event and its data in `src/events.ts`. Data carries ids only.

## What the catalogue test holds every command to

- unknown input keys are refused
- every permission it asks for is held by somebody
- a consequential command has a preview and becomes a proposal for every actor
- commands in the closed categories (accounts, credentials, webhooks, data sync, data export, platform administration) are refused to every AI door
- an AI door may run a command directly only if it is a read
- the list of commands exposed to an AI door is pinned, and it is empty until a phase decides otherwise
- the list of commands open to the public site is pinned too. A visitor can run a command only if it is a read that opens itself with `exposure: { site: true }`, and can never propose one

## The public site is a front door

A request for a studio's public page runs a command as a `visitor`: nobody is signed in, and the studio comes from the request's host name. The reads open to it (`site.view-page`, `site.view-map`, and `site.preview-page` for the holder of a preview link) read live versions only and answer with a public DTO: no ids, no drafts, nobody's name. Looking at a page leaves no audit entry.

A visitor may also hand in one kind of form (ADR 0045): a `write` that opens itself with `exposure: { siteForm: true }`. `lead.submit` is the only one. The site's route puts a keyed hash of the sender's address on the actor (`sender`), never the address. Whatever the spam rules decide, the visitor hears the same answer, and nothing a visitor does is written to the audit log.

## The block vocabulary

What a public page can contain is defined once, in `src/site/domain/`: fourteen block types, formatted text as a tree (never HTML), links that can only lead to safe places, and the looks a site can have. It is pure and exported as `@studio/core/site`. Commands validate with it, `packages/site-blocks` renders it, and the editor and the AI drafts will use the same schemas.

To add a block type: add its schema to `blocks.ts` and to the union, give it a sample in `src/testing/sample-blocks.ts`, write its renderer in `packages/site-blocks`, and list its fields for the editor in `fields.ts`. TypeScript refuses to compile until all four exist.

## A page while it is being written

The editor never cuts a version by itself (ADR 0037).

- `page.draft` opens a page: its working copy, or its newest version when nothing was changed since.
- `page.autosave` saves what was typed, finished or not, and names the revision it saw. A stale save is refused and changes nothing. It is the one command that leaves no audit entry when it succeeds.
- `finishDraft` (in `src/site/domain/draft.ts`) is the one way from a working copy to a page. It says what is missing by place and code.
- `page.save-draft` cuts the version, from a finished page. While a working copy exists it must name that working copy, which is gone afterwards.
- `page.preview-draft` answers with the page as the one renderer takes it: the working copy, or the newest version while something is missing, together with what is missing.

Three more pure parts in `src/site/domain/` are what the editor's screen is made of, each with its own tests:

- `editing.ts`: the rules of saving. An editor counts its own changes, a save remembers the count it holds, and a save that comes back never touches what is on screen. `createEditingSession` decides when a save leaves; the screen only gives it a timer and the save itself.
- `updateDraft` (in `draft.ts`): the one function through which a screen changes a working copy, always against the copy as it is at that moment.
- `fields.ts`: what the editor asks for in each kind of block.

## Addresses that lead somewhere else

Redirects and moving a page (ADR 0038).

- `addressKey` (in `src/site/domain/redirect.ts`) is the one spelling of an address somebody asks for. A redirect is kept in it, and a request is brought into it before it is looked up.
- `redirect.add`, `redirect.remove`, `redirect.import` and `page.move` each change what a visitor is answered, so each is a proposal. A list is one proposal with what it would do counted out.
- A redirect never starts where a page is public and never leads where none is. A list with one such line is refused as a whole and names the line.
- `page.move` writes the redirect first and moves the page second: the database refuses them the other way round.
- A page has a kind (`page`, `landing`, `post`), fixed when it is made. A landing page is answered without a menu.

## Uploaded photographs

`src/media/` holds the commands and rules of the photograph library (ADR 0033).

- An upload is two commands with the browser's own work in between: `asset.begin-upload` records the file and says where it will lie, and `asset.complete-upload` tells the image job. Neither talks to storage.
- Only the jobs app holds `assets:process`, so only the image pipeline can say a file is ready or refused.
- A file's place in storage is made from ids. The public knows a file by a second, random name (`publicToken()`), which is what a block's `ref` holds and what a size's address starts with.
- `page.add-pictures` puts photographs into a gallery as a new draft, in the order they were uploaded, each once.
- A page cannot be saved or published with a picture the library cannot show, and `asset.remove` refuses a photograph a page shows.

`src/media/domain/` is pure and exported as `@studio/core/media`: what may be uploaded, how a large file is cut into parts, and which sizes the pipeline makes. The browser's upload form, the commands and the jobs read the same numbers.

## Importing from a browser bundle

`@studio/core` and `@studio/core/kernel` reach the database, so only server code may import them. A client component imports the pure parts: `@studio/core/slug`, `@studio/core/settings`, `@studio/core/site` and `@studio/core/media`.
