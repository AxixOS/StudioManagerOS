// Makes the invented old system beside the dev database (ADR 0062), to move a studio from on this machine.
//
//   pnpm --filter @studio/jobs migration:old-system <pack folder>
//
// Every row is invented. The blog posts carry the addresses of the pack's URL
// inventory, with invented words as long as the inventory measured, so the
// check can be run against the migrated site here. Made afresh each time.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDatabaseUrl, localDev } from '@studio/config/env';
import { inventorySchema } from '@studio/core/migration';
import { createOldSystem, oldSystemRows } from '@studio/db/local';
import { isPost } from './pack-files.ts';

const pack = process.argv[2];
if (pack === undefined) {
  console.error('usage: migration:old-system <pack folder>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const inventory = inventorySchema.parse(
  JSON.parse(readFileSync(join(resolve(root, pack), 'url-inventory.json'), 'utf8')),
);
const posts = inventory.urls
  .filter((entry) => entry.disposition === 'must-survive' && isPost(entry.path))
  .map((entry) => ({
    slug: entry.path.replace(/^\/blog\//, '').replace(/\/$/, ''),
    title: (entry.h1 ?? entry.title ?? 'Beitrag').slice(0, 80),
    words: entry.words,
  }));
await createOldSystem(localDatabaseUrl(localDev.superuser, { database: 'postgres' }), { posts });
const rows = oldSystemRows(posts);
console.log(
  `the invented old system is made: ${Object.entries(rows)
    .map(([table, list]) => `${table} ${String(list.length)}`)
    .join(', ')}`,
);
