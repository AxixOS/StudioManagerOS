/**
 * The demo studios' pages are written by hand in `packages/db`, which cannot
 * see the block vocabulary. This test reads every one of them through the real
 * schemas, and then through the public command, so a typo in the demo content
 * fails here instead of on somebody's screen.
 */
import { demoPhotographs, demoSites, demoStudios, withPhotographs } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands, registry } from '../src/commands.ts';
import { createKernel, createRelay, type Kernel } from '../src/kernel/index.ts';
import {
  BLOCK_TYPES,
  LAYOUTS,
  lookSchema,
  pageDocumentSchema,
  pagePathSchema,
  type Block,
} from '../src/site/domain/index.ts';
import { asVisitor, recordingSink } from '../src/testing/index.ts';
import { openDatabase } from './helpers.ts';

const sites = Object.entries(demoSites) as [keyof typeof demoSites, (typeof demoSites)['a']][];
const pages = sites.flatMap(([studio, site]) => site.pages.map((page) => ({ studio, page })));

/** Every address a block links to: buttons, service cards and links inside text. */
function linksIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(linksIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'href' && typeof inner === 'string' ? [inner] : linksIn(inner),
  );
}

describe('the demo sites as written', () => {
  it.each(pages)('$studio $page.path is a valid page', ({ page }) => {
    expect(pagePathSchema.safeParse(page.path).success).toBe(true);
    const { title, seoTitle, seoDescription, blocks } = page;
    const parsed = pageDocumentSchema.safeParse({ title, seoTitle, seoDescription, blocks });
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(page.blocks.length).toBeGreaterThan(0);
  });

  it.each(sites)('the look of studio %s exists', (_studio, site) => {
    expect(lookSchema.safeParse(site.look).success).toBe(true);
  });

  it('between them use every block type and both layouts', () => {
    const used = new Set(pages.flatMap(({ page }) => page.blocks.map((block) => block.type)));
    expect([...used].sort()).toEqual([...BLOCK_TYPES].sort());
    expect(new Set(sites.map(([, site]) => site.look.layout))).toEqual(new Set(LAYOUTS));
  });

  it.each(sites)('studio %s links only to pages and blocks that exist', (_studio, site) => {
    const paths = new Set<string>(site.pages.map((page) => page.path));
    for (const page of site.pages) {
      const anchors = new Set(page.blocks.map((block) => `#${String(block.id)}`));
      for (const href of linksIn(page.blocks)) {
        if (href.startsWith('#')) expect(anchors, `${page.path} → ${href}`).toContain(href);
        else if (href.startsWith('/')) {
          expect(paths, `${page.path} → ${href}`).toContain(href.split('#')[0]);
        }
      }
    }
  });

  it.each(sites)(
    'studio %s translates only pages that exist, into another language',
    (_s, site) => {
      const byKey = new Map(site.pages.map((page) => [page.key, page]));
      expect(byKey.size).toBe(site.pages.length);
      for (const page of site.pages) {
        if (!('translationOf' in page) || page.translationOf === undefined) continue;
        const original = byKey.get(page.translationOf);
        expect(original, page.key).toBeDefined();
        expect(original?.locale, page.key).not.toBe(page.locale);
      }
    },
  );

  it('every contact detail is one that can reach nobody', () => {
    const everything = JSON.stringify(pages);
    for (const address of everything.match(/[\w.+-]+@[\w.-]+/g) ?? []) {
      expect(address).toMatch(/\.example$/);
    }
    // Numbers set aside for fiction by the German and the British regulator.
    for (const number of everything.match(/tel:\+?\d+/g) ?? []) {
      expect(number).toMatch(/^tel:\+(493023125\d{3}|441632960\d{3})$/);
    }
  });
});

describe('the demo sites as seeded', () => {
  const db = openDatabase();
  let kernel: Kernel;

  beforeAll(() => {
    kernel = createKernel({ db, registry, relay: createRelay({ db, sink: recordingSink() }) });
  });

  afterAll(async () => {
    await db.close();
  });

  it.each(pages)('$studio $page.path is live, block for block', async ({ studio, page }) => {
    const result = await kernel.run(
      commands.site.viewPage,
      { path: page.path },
      asVisitor(demoStudios[studio].id),
    );
    if (result.status !== 'done') throw new Error('site.view-page did not run.');
    expect(result.output.page).toMatchObject({ locale: page.locale, title: page.title });
    expect(result.output.page?.blocks).toEqual(page.blocks as unknown as Block[]);
    expect(result.output.site).toMatchObject({
      name: demoStudios[studio].name,
      host: demoStudios[studio].host,
      look: demoSites[studio].look,
    });
  });

  it('the German studio has an English side, and the English studio has one language', async () => {
    const homes = async (studio: keyof typeof demoStudios): Promise<unknown> => {
      const result = await kernel.run(
        commands.site.viewPage,
        { path: '/' },
        asVisitor(demoStudios[studio].id),
      );
      return result.status === 'done' ? result.output.site.homes : undefined;
    };
    expect(await homes('a')).toEqual([
      { locale: 'de', path: '/' },
      { locale: 'en', path: '/en' },
    ]);
    expect(await homes('b')).toEqual([{ locale: 'en', path: '/' }]);
  });
});

/** The name of every drawn picture in a value, and the description of every library picture. */
function picturesIn(value: unknown): { drawn: string[]; described: string[] } {
  if (Array.isArray(value)) {
    const inner = value.map(picturesIn);
    return {
      drawn: inner.flatMap((found) => found.drawn),
      described: inner.flatMap((found) => found.described),
    };
  }
  if (typeof value !== 'object' || value === null) return { drawn: [], described: [] };
  const record = value as Record<string, unknown>;
  if (record.source === 'demo') return { drawn: [String(record.name)], described: [] };
  if (record.source === 'library') return { drawn: [], described: [String(record.alt)] };
  return picturesIn(Object.values(record));
}

describe('the demo sites with photographs in place of the drawings', () => {
  // On a machine that has the photographs, each gets a name like this from the library.
  const placedFor = (studio: keyof typeof demoPhotographs) =>
    new Map(
      demoPhotographs[studio].flatMap((photograph, index) =>
        'standsFor' in photograph
          ? [
              [
                photograph.standsFor,
                { ref: index.toString(16).padStart(32, '0'), alt: photograph.alt },
              ] as const,
            ]
          : [],
      ),
    );

  it.each(sites)('studio %s has one photograph for every drawing it shows', (studio, site) => {
    const drawn = new Set(site.pages.flatMap((page) => picturesIn(page.blocks).drawn));
    const stoodInFor = demoPhotographs[studio].flatMap((photograph) =>
      'standsFor' in photograph ? [photograph.standsFor] : [],
    );
    expect([...stoodInFor].sort()).toEqual([...drawn].sort());
    const files = demoPhotographs[studio].map((photograph) => photograph.file);
    expect(new Set(files).size).toBe(files.length);
  });

  it.each(pages)('$studio $page.path stays a valid page, in its own language', (entry) => {
    const { studio, page } = entry;
    const blocks = withPhotographs(page.blocks, page.locale, placedFor(studio));
    const { title, seoTitle, seoDescription } = page;
    const parsed = pageDocumentSchema.safeParse({ title, seoTitle, seoDescription, blocks });
    expect(parsed.error?.issues ?? []).toEqual([]);

    const { drawn, described } = picturesIn(blocks);
    expect(drawn).toEqual([]);
    const inThisLanguage: string[] = demoPhotographs[studio].map((photograph) =>
      page.locale === 'de' && 'de' in photograph.alt ? photograph.alt.de : photograph.alt.en,
    );
    for (const alt of described) expect(inThisLanguage).toContain(alt);
  });
});
