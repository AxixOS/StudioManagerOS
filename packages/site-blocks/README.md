# @studio/site-blocks

The one renderer of studios' public pages (ADR 0013, ADR 0030). Every public page, whatever it is for, is a list of typed blocks drawn by this package: the homepage, a service page, a landing page, a blog post.

## What is where

| Part | Lives in | Why |
|---|---|---|
| What a block may contain (schemas) | `packages/core/src/site/domain/` | Commands validate with them, the editor checks what was typed with them, and the AI drafts will too. |
| How a block is drawn | `src/blocks/`, one function per block type | The only renderer. |
| The frame around a page | `src/chrome/` | Skip link, header with menu and languages, footer, "not found". |
| A whole public page | `src/document.tsx`, `src/head.ts` | From `<html>` to `</html>`: the head built from data, the stylesheet and the look inside it (ADR 0041). |
| A look as CSS | `src/theme.ts`, `src/styles.css` | Colours, radius and typefaces as custom properties. |
| Data for search engines | `src/structured-data.ts`, `src/seo.ts` | Built from the same blocks a visitor sees. |
| A picture | `src/parts/picture.tsx` | Its shape is always in the page; an uploaded photograph comes in two formats and several sizes. |
| The site's own words | `src/messages/{de,en}.json` | "Skip to content", "from €290". Everything else is the studio's text. |

## Rules

- **No web framework.** This package depends on React and on the block vocabulary, and lint refuses anything else. Links are plain links. So the same components can draw the live site, a preview in the editor and the onboarding preview.
- **No component runs in the browser** (ADR 0041). A public page is drawn once on the server and sent as a plain document. A block that must react to a press brings a few lines of plain script, written out in full and tested, and works without them: the video's play link leads to the player, and its script only puts the player in the picture's place. A repository test refuses a client component here.
- **No colour of its own.** A block uses colour roles (`bg-ground`, `text-ink`, `bg-brand`) and never a raw colour. The roles are set per studio by `lookCss`.
- **Where the two layouts differ, a class says so:** `editorial:text-left`. Most of a block is the same in both.
- **Nothing a studio types becomes markup.** Formatted text is drawn element by element from its stored tree; no string is inserted as HTML.
- **Words are never set on top of a photograph.**
- **Every picture has its words and its size in the page,** so nothing is silent and nothing jumps while it loads. A class may give a picture another shape (`aspect-[4/3]`), but never reset it (`aspect-auto`): that throws away the place the browser keeps free.
- **A picture is drawn by `Picture` and nothing else.** A drawn demo picture is one file. A photograph from the studio's library is offered as AVIF first and WebP second, each in every size that was made, with a blurred stand-in behind it. Every caller says how wide the picture is drawn (`sizes`), so the browser fetches the smallest size that is sharp.
- **A picture the page was not told about is left out,** and a gallery closes up. The renderer never draws a broken picture.
- **A link in the header is at least 44 px tall,** and the focus ring is never removed.

## Adding a block type

1. Add its schema to `packages/core/src/site/domain/blocks.ts`, and to the union at the bottom of that file.
2. Give it a sample in `packages/core/src/testing/sample-blocks.ts`.
3. Write its renderer here and list it in `src/blocks/index.tsx`.
4. List its fields for the editor in `packages/core/src/site/domain/fields.ts`.

TypeScript does not compile until all four exist, and a test holds the list of fields against the schema: a field the schema has and the editor does not ask for would be content nobody can type. The render test then draws the new block with every other one, and the smoke suite's accessibility and speed checks see it as soon as a demo page uses it.

## The web app's side

The app imports `@studio/site-blocks/styles.css` after Tailwind and points Tailwind at this package's source (`apps/web/src/app/(site)/site.css`), because the class names are here. That stylesheet is compiled into a committed module (`pnpm --filter @studio/web site-css`) which every public page carries inside itself. The editor's preview imports the same file the framework's way.
