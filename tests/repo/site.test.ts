/**
 * Checks on the public site that no single file can guarantee:
 *   - every demo picture the block vocabulary names exists, at the size it says
 *   - the proxy leaves alone exactly what it must
 *   - every word the site itself says is used somewhere
 */
import { spawnSync } from 'node:child_process';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEMO_MEDIA, DEMO_MEDIA_PATH, SITE_ROUTE } from '@studio/core/site';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string): string => readFileSync(`${root}${path}`, 'utf8');

describe('demo pictures', () => {
  const folder = `apps/web/public${DEMO_MEDIA_PATH}`;
  const names = Object.keys(DEMO_MEDIA) as (keyof typeof DEMO_MEDIA)[];

  it('the folder holds exactly the pictures the vocabulary names', () => {
    expect(readdirSync(`${root}${folder}`).sort()).toEqual(
      names.map((name) => `${name}.svg`).sort(),
    );
  });

  it.each(names)('%s is drawn at the size the vocabulary says', (name) => {
    const { width, height } = DEMO_MEDIA[name];
    const svg = read(`${folder}/${name}.svg`);
    expect(svg).toContain(`viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"`);
    // A drawing, not a wrapper around something else: nothing is loaded from anywhere.
    expect(svg).not.toMatch(/<image|<script|href=|<foreignObject/);
  });
});

describe('the proxy', () => {
  const proxy = read('apps/web/src/proxy.ts');

  it('runs for every request except the framework’s own files and the demo pictures', () => {
    const matcher = /matcher: \['([^']+)'\]/.exec(proxy)?.[1];
    expect(matcher).toBe(`/((?!_next/|${DEMO_MEDIA_PATH.slice(1)}/).*)`);
  });

  it('asks the database one question and nothing else: where an address leads', () => {
    expect(proxy).toContain("from '@studio/core/site'");
    // Nothing of the command layer, and not the database door the pages use (ADR 0029).
    expect(proxy).not.toMatch(/@studio\/db|getKernel|getDatabase|@\/server\/(?!address-book\.ts)/);
    expect(proxy.match(/@\/server\//g)).toHaveLength(1);

    // The one module it may use holds its own connections and asks through one narrow
    // function, which takes one host and one address and cannot list anything (ADR 0038).
    const book = read('apps/web/src/server/address-book.ts');
    expect(book).not.toMatch(/getDatabase|getKernel|withStudio|withPlatform|@studio\/core/);
    expect(book.match(/holder\.studioAddressBook\.\w+/g)).toEqual([
      'holder.studioAddressBook.redirectFor',
    ]);
    expect(book).toContain('maxConnections: 2');
  });

  it('answers a moved address with a 301, and only a request that reads', () => {
    expect(proxy).toContain('NextResponse.redirect(moved, 301)');
    expect(proxy).toMatch(/request\.method === 'GET' \|\| request\.method === 'HEAD'/);
  });

  it('the internal route it rewrites to is the one that answers every address of a site', () => {
    const files = globSync('apps/web/src/app/**/{page,route,layout}.{ts,tsx}', { cwd: root }).map(
      (file) => file.replaceAll('\\', '/'),
    );
    const under = files.filter((file) => file.includes(`)${SITE_ROUTE}/`)).sort();
    // A plain document for every address, the two files a search engine asks for, and the
    // public MCP server customers' AI assistants ask (ADR 0057). No page, no layout: nothing of
    // the framework's own drawing reaches a public page (ADR 0041).
    expect(under).toEqual([
      `apps/web/src/app/(site)${SITE_ROUTE}/[host]/[[...path]]/route.tsx`,
      `apps/web/src/app/(site)${SITE_ROUTE}/[host]/mcp/route.ts`,
      `apps/web/src/app/(site)${SITE_ROUTE}/[host]/robots.txt/route.ts`,
      `apps/web/src/app/(site)${SITE_ROUTE}/[host]/sitemap.xml/route.ts`,
    ]);
  });
});

describe('a public page as a plain document (ADR 0041)', () => {
  it('is made from components in one place only', () => {
    const users = [
      ...globSync('apps/web/src/**/*.{ts,tsx}', { cwd: root }),
      ...globSync('packages/*/src/**/*.{ts,tsx}', { cwd: root }),
    ]
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => read(file).includes('react-dom/server'));
    expect(users).toEqual([`apps/web/src/app/(site)${SITE_ROUTE}/[host]/[[...path]]/route.tsx`]);
  });

  it('runs no component that needs the browser', () => {
    const clientCode = globSync('packages/site-blocks/src/**/*.{ts,tsx}', { cwd: root })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /^['"]use client['"]/m.test(read(file)));
    expect(clientCode).toEqual([]);
  });

  it('carries the stylesheet the blocks use today', () => {
    // Compiles the site's stylesheet again and compares it with the committed module.
    const check = spawnSync(process.execPath, ['scripts/site-css.ts', '--check'], {
      cwd: `${root}apps/web`,
      encoding: 'utf8',
    });
    expect(`${check.stdout}${check.stderr}`.trim()).toMatch(/up to date/);
    expect(check.status).toBe(0);
  }, 60_000);
});

describe('the words the site itself says', () => {
  type Tree = { [key: string]: Tree | string };
  const flatten = (tree: Tree, prefix = ''): string[] =>
    Object.entries(tree).flatMap(([key, value]) => {
      const path = prefix === '' ? key : `${prefix}.${key}`;
      return typeof value === 'string' ? [path] : flatten(value, path);
    });

  const code = [
    ...globSync('packages/site-blocks/src/**/*.{ts,tsx}', { cwd: root }),
    ...globSync('apps/web/src/app/(site)/**/*.{ts,tsx}', { cwd: root }),
  ]
    .filter((file) => !/\.test\.tsx?$/.test(file))
    .map((file) => read(file.replaceAll('\\', '/')))
    .join('\n');

  it('holds no message that nothing shows', () => {
    const keys = flatten(JSON.parse(read('packages/site-blocks/src/messages/en.json')) as Tree);
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((key) => !code.includes(`'${key}'`))).toEqual([]);
  });
});
