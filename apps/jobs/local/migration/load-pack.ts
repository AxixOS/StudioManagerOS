// Puts a content pack into a studio of its own on this machine, to look at and to check (ADR 0062).
//
//   pnpm --filter @studio/jobs migration:load <pack folder>
//
// Development only: the studio is made for the first demo owner, its pages go
// in through `page.create`, and the whole site is published through its
// proposal, asked for and approved by that owner, as in the app. The import
// does the same for a real move. Run it again and the pages are added anew in
// a fresh studio. Prints counts and the site's address, never a page's words.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commands } from '@studio/core';
import type { UserActor } from '@studio/core/kernel';
import {
  documentOf,
  packPageSchema,
  packSiteSchema,
  privateReviewsSchema,
  type PackPage,
} from '@studio/core/migration';
import { demoStudios } from '@studio/db/local';
import { createContainer } from '../../src/container.ts';

const pack = process.argv[2];
if (pack === undefined) {
  console.error('usage: migration:load <pack folder>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const packDir = resolve(root, pack);
const local = join(root, '.local', 'migration', basename(packDir));
const privateFile = join(local, 'reviews.json');
const reviews = existsSync(privateFile)
  ? privateReviewsSchema.parse(JSON.parse(readFileSync(privateFile, 'utf8')))
  : undefined;
const pages: PackPage[] = readdirSync(join(packDir, 'pages'))
  .map((file) =>
    packPageSchema.parse(JSON.parse(readFileSync(join(packDir, 'pages', file), 'utf8'))),
  )
  // The pages in the first language first, so a translation finds the page it translates.
  .sort((a, b) => Number(a.translationOf !== undefined) - Number(b.translationOf !== undefined));

const c = createContainer();
try {
  const { person } = demoStudios.a.team[0];
  const outside: UserActor = {
    kind: 'user',
    door: 'ui',
    userId: person.id,
    email: person.email,
    role: null,
    studioId: null,
  };
  const slug = `migrated-${Date.now().toString(36)}`;
  const created = await c.kernel.run(
    commands.studio.create,
    {
      name: 'Migrated studio (local)',
      defaultLocale: 'de',
      timeZone: 'Europe/Vienna',
      currency: 'EUR',
      slug,
    },
    outside,
  );
  if (created.status !== 'done') throw new Error('studio.create asked for approval');
  const owner: UserActor = { ...outside, role: 'owner', studioId: created.output.studioId };

  const ids = new Map<string, string>();
  for (const page of pages) {
    const translationOf =
      page.translationOf === undefined ? undefined : ids.get(page.translationOf);
    const made = await c.kernel.run(
      commands.page.create,
      {
        locale: page.locale,
        kind: 'page',
        path: page.path,
        navOrder: page.navOrder ?? null,
        ...(translationOf === undefined ? {} : { translationOf }),
        document: documentOf(page, reviews),
      },
      owner,
    );
    if (made.status !== 'done') throw new Error('page.create asked for approval');
    ids.set(page.path, made.output.id);
  }
  const site = packSiteSchema.parse(JSON.parse(readFileSync(join(packDir, 'site.json'), 'utf8')));
  for (const [locale, footer] of Object.entries(site.footer)) {
    const footerAsked = await c.kernel.run(
      commands.site.setFooter,
      { locale, footer } as never,
      owner,
    );
    if (footerAsked.status !== 'proposed')
      throw new Error('site.set-footer did not ask for approval');
    await c.kernel.approve(footerAsked.proposal.id, owner);
  }
  if (site.analyticsId !== null) {
    // The analytics ID goes with the legal profile. On this machine the profile is invented;
    // the real one is the studio's to give before the cut-over (see the runbook).
    const legal = await c.kernel.run(
      commands.site.setLegal,
      {
        profile: {
          businessName: 'Beispielstudio (local)',
          representative: 'Beispiel Person',
          street: 'Beispielgasse 1',
          postcode: '1010',
          city: 'Wien',
          country: 'Österreich',
          email: 'studio@example.invalid',
          phone: null,
          vatId: null,
          registerNumber: null,
          registerCourt: null,
          gisaNumber: null,
          trade: 'Berufsfotograf',
          tradeAuthority: 'Beispielbehörde',
          chamber: null,
          editorialLine: 'Fotografie in Wien.',
        },
        analyticsId: site.analyticsId,
      },
      owner,
    );
    if (legal.status !== 'proposed') throw new Error('site.set-legal did not ask for approval');
    await c.kernel.approve(legal.proposal.id, owner);
  }
  const asked = await c.kernel.run(commands.site.publish, {}, owner);
  if (asked.status !== 'proposed') throw new Error('site.publish did not ask for approval');
  await c.kernel.approve(asked.proposal.id, owner);
  writeFileSync(
    join(local, 'studio.json'),
    `${JSON.stringify({ slug, studioId: created.output.studioId })}\n`,
  );
  console.log(
    `${pages.length} pages, reviews ${reviews === undefined ? 'invented' : 'from the private part'}`,
  );
  console.log(`http://${slug}.localhost:3000/`);
} finally {
  c.storage.close();
  await c.db.close();
}
