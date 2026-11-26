// Makes the example content pack's source from an invented old site (ADR 0063, Phase 21).
//
//   pnpm --filter @studio/jobs migration:example
//   pnpm --filter @studio/jobs migration:pack migration/example
//
// The public distribution cannot carry a real studio's pack, but its migration
// tests need one. The Lichtwerk fixture site, which onboarding's tests read, is
// the old site here: its pages are written where a capture would put them, and
// measured into a URL inventory the way the old system froze its own, with three
// invented blog posts that come with the invented old database. Nothing is
// fetched; everything in it is invented.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measure } from '@studio/core/migration';
import { FIXTURE_SITES } from '../fixtures/sites.ts';
import { capturedFile } from './pack-files.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const packDir = join(root, 'migration', 'example');
const local = join(root, '.local', 'migration', 'example', 'html');
mkdirSync(local, { recursive: true });
mkdirSync(packDir, { recursive: true });

const origin = 'https://lichtwerk.example';
const urls = [];
for (const [path, page] of Object.entries(FIXTURE_SITES.lichtwerk.pages ?? {})) {
  // A page the old site closes to robots was never in its inventory.
  if (path.startsWith('/intern')) continue;
  writeFileSync(join(local, capturedFile(path)), page.body);
  const measured = measure(page.body, 200, `${origin}${path}`);
  urls.push({
    path: path === '/' ? '/' : `${path}/`,
    status: 200,
    finalPath: path === '/' ? '/' : `${path}/`,
    title: measured.title,
    h1: measured.h1,
    words: measured.words,
    disposition: 'must-survive',
  });
}
// The blog lives in the old database: its posts are invented there at these addresses.
for (const [slug, title, words] of [
  ['licht-im-studio', 'Licht im Studio', 320],
  ['familienfotos-planen', 'Familienfotos planen', 280],
  ['neugeborene-in-ruhe', 'Neugeborene in Ruhe fotografieren', 350],
] as const) {
  urls.push({
    path: `/blog/${slug}`,
    status: 200,
    finalPath: `/blog/${slug}`,
    title: `${title} | Lichtwerk`,
    h1: title,
    words,
    disposition: 'must-survive',
  });
}
urls.push({
  path: '/warenkorb',
  status: 200,
  finalPath: '/warenkorb/',
  title: 'Lichtwerk',
  h1: null,
  words: 12,
  disposition: 'functional',
});

const inventory = {
  generatedAt: '2026-11-25',
  origin,
  note: 'An invented old site (the Lichtwerk fixture), measured as a real one would be: the example a migration is tested with where no real studio may be.',
  counts: {
    total: urls.length,
    mustSurvive: urls.filter((url) => url.disposition === 'must-survive').length,
    functional: 1,
    delete: 0,
    review: 0,
  },
  urls,
  acceptance:
    'For every url with disposition "must-survive": the migrated site must return 200 at the same path, with a non-empty title and h1, and words >= 90% of the figure recorded here.',
};
writeFileSync(join(packDir, 'url-inventory.json'), `${JSON.stringify(inventory, null, 2)}\n`);
writeFileSync(join(packDir, 'redirects.txt'), '/warenkorb /preise\n/home /\n');
console.log(`${String(inventory.counts.mustSurvive)} addresses that must survive, written`);
