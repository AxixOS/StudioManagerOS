// Reads a studio's old website once, for its migration (ADR 0062, plan decision 23).
//
//   pnpm --filter @studio/jobs migration:capture <pack folder>
//
// The pack folder holds the old site's URL inventory. Every page that must
// survive and is not a blog post (those come with the data) is fetched once,
// as the inventory's baseline was: a plain GET, no script run. The answers are
// kept as they came in `.local/migration/<pack>/html/`, outside the
// repository, so the pack can be made from them again without asking the site
// a second time. Nothing of a page is printed: only its address, status and size.
//
// It goes through the one guarded fetcher, says who it is, asks robots.txt
// first and reads one page a second. Tests never run it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { product } from '@studio/config/product';
import { inventorySchema, mustSurvive } from '@studio/core/migration';
import robotsParserModule from 'robots-parser';
import { createFetcher } from '../../src/outbound/fetcher.ts';
import { capturedFile, isPost } from './pack-files.ts';

interface Robots {
  isAllowed(url: string, userAgent?: string): boolean | undefined;
}
// A CommonJS module whose types this project's settings do not read as callable (as in the reader).
const robotsParser = robotsParserModule as unknown as (url: string, contents: string) => Robots;

const pack = process.argv[2];
if (pack === undefined) {
  console.error('usage: migration:capture <pack folder>');
  process.exit(1);
}
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const packDir = resolve(root, pack);
const inventory = inventorySchema.parse(
  JSON.parse(readFileSync(join(packDir, 'url-inventory.json'), 'utf8')),
);
const out = join(root, '.local', 'migration', basename(packDir), 'html');
mkdirSync(out, { recursive: true });

const robotsName = `${product.name}-reader`;
const fetcher = createFetcher({ userAgent: `${robotsName}/1.0 (moving a studio's own website)` });
const origin = new URL(inventory.origin).origin;
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

const rules = await fetcher.request({
  url: `${origin}/robots.txt`,
  maxBytes: 500_000,
  timeoutMs: 12_000,
});
const robots =
  rules.status === 200 && !rules.contentType.includes('html')
    ? robotsParser(`${origin}/robots.txt`, rules.body.toString('utf8'))
    : undefined;

const paths = mustSurvive(inventory)
  .map((entry) => entry.path)
  .filter((path) => !isPost(path));
console.log(`capturing ${paths.length} pages of ${origin}`);
let failed = 0;
for (const path of paths) {
  const url = `${origin}${path}`;
  if (robots?.isAllowed(url, robotsName) === false) {
    console.log(`  skip  ${path} (robots.txt)`);
    failed += 1;
    continue;
  }
  try {
    const page = await fetcher.request({ url, maxBytes: 3_000_000, timeoutMs: 15_000 });
    writeFileSync(join(out, capturedFile(path)), page.body);
    console.log(`  ${page.status}   ${path} ${Math.round(page.body.length / 1024)} KB`);
    if (page.status !== 200) failed += 1;
  } catch (error) {
    console.log(`  fail  ${path} ${error instanceof Error ? error.message.slice(0, 60) : ''}`);
    failed += 1;
  }
  await sleep(1_000);
}
await fetcher.close();
console.log(`captured ${paths.length - failed} of ${paths.length}`);
process.exit(failed === 0 ? 0 : 1);
