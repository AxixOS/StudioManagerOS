// Holds a site to the old site's URL inventory (ADR 0062).
//
//   pnpm --filter @studio/jobs migration:check <pack folder> <origin>
//
// For the site on this machine, or for the deployed platform before the
// cut-over: every page that must survive answers 200 at its own address with a
// title and heading of its own and at least 90% of its words. The exit code is
// the number of failures, as the old verifier's was.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkInventory, inventorySchema } from '@studio/core/migration';

const [pack, target] = process.argv.slice(2);
if (pack === undefined || target === undefined) {
  console.error('usage: migration:check <pack folder> <origin>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const inventory = inventorySchema.parse(
  JSON.parse(readFileSync(join(resolve(root, pack), 'url-inventory.json'), 'utf8')),
);
const origin = target.replace(/\/$/, '');
// The words of the old pages' choice lists, left out on both sides (ADR 0062).
const selectsFile = join(resolve(root, pack), 'selects.json');
const selects = existsSync(selectsFile)
  ? (JSON.parse(readFileSync(selectsFile, 'utf8')) as Record<string, number>)
  : {};

const result = await checkInventory(
  inventory,
  async (path) => {
    // The address the operator gave: this machine's site or the platform's. Never a typed one.
    const response = await fetch(origin + path, { redirect: 'follow' });
    return { html: await response.text(), status: response.status, finalUrl: response.url };
  },
  selects,
);

console.log(`target      : ${origin}`);
console.log(`homepage h1 : ${result.homeHeading ?? '(none)'}`);
console.log(`baseline    : ${inventory.urls.length} paths captured ${inventory.generatedAt}`);
for (const failure of result.failures) {
  console.log(`  FAIL  ${failure.path}\n        ${failure.why.join('; ')}`);
}
console.log(
  `checked ${result.checked} must-survive pages: ${result.checked - result.failures.length} pass, ${result.failures.length} fail`,
);
process.exit(result.failures.length);
