import { describe, expect, it } from 'vitest';
import {
  checkInventory,
  inventorySchema,
  judge,
  measure,
  wordsOf,
  type InventoryEntry,
} from './inventory.ts';

const words = (count: number, word = 'Wort'): string =>
  Array.from({ length: count }, () => word).join(' ');
const page = (title: string, h1: string, body: string): string =>
  `<!doctype html><html><head><title>${title}</title><style>.a{color:red}</style>` +
  `<script type="application/ld+json">{"name":"many words in here"}</script></head>` +
  `<body><h1 class="x">${h1}</h1><p>${body}</p></body></html>`;

const entry = (path: string, wordCount: number): InventoryEntry => ({
  path,
  status: 200,
  title: 'T',
  h1: 'H',
  words: wordCount,
  disposition: 'must-survive',
});

describe('measuring a page as the old verifier did', () => {
  it('counts the words outside tags, scripts and styles, entities left out', () => {
    expect(wordsOf('<p>Ein&nbsp;Satz <b>mit</b> drei</p><script>x y z</script>')).toBe(
      'Ein Satz mit drei',
    );
    const measured = measure(page('Titel', 'Überschrift', words(10)), 200, 'http://x.test/a/');
    expect(measured).toEqual({
      status: 200,
      finalPath: '/a/',
      title: 'Titel',
      h1: 'Überschrift',
      // The title, the heading and the ten words.
      words: 12,
      selectWords: 0,
    });
  });

  it('has no title or heading where the page has none', () => {
    expect(measure('<p>nichts</p>', 200, 'http://x.test/').title).toBeNull();
    expect(measure('<title></title><p>nichts</p>', 200, 'http://x.test/').h1).toBeNull();
  });
});

describe('judging a page against its baseline', () => {
  const good = measure(page('T', 'Babyfotos', words(100)), 200, 'http://x.test/babyfotos-wien');

  it('passes a page at its own address without a trailing slash', () => {
    expect(judge(entry('/babyfotos-wien/', 100), good, 'Familienfotograf')).toEqual([]);
  });

  it('fails a page that answers with the homepage, the catch-all the check exists for', () => {
    const copy = measure(page('T', 'Familienfotograf', words(100)), 200, 'http://x.test/x/');
    expect(judge(entry('/x/', 100), copy, 'Familienfotograf')).toEqual(['homepage']);
  });

  it('fails a page with fewer than 90% of its words, but not a stub of 80 or fewer', () => {
    expect(judge(entry('/babyfotos-wien/', 120), good, null)).toEqual(['words:102/120']);
    expect(judge(entry('/babyfotos-wien/', 113), good, null)).toEqual([]);
    const stub = measure(page('T', 'G', 'kurz'), 200, 'http://x.test/gutschein/');
    expect(judge(entry('/gutschein/', 80), stub, null)).toEqual([]);
  });

  it("leaves the words of a form's choice lists out, on both sides", () => {
    const form = (options: number): string =>
      page(
        'Kontakt',
        'Kontakt',
        `${words(60)}<select>${words(options, '<option>Land</option>')}</select>`,
      );
    const ours = measure(form(0), 200, 'http://x.test/kontakt');
    // The old page had 100 words, 40 of them its country list: 60 remain to hold the page to.
    expect(judge(entry('/kontakt/', 100), ours, null, 40)).toEqual([]);
    expect(judge(entry('/kontakt/', 100), ours, null)).toEqual(['words:62/100']);
    expect(measure(form(5), 200, 'http://x.test/kontakt').selectWords).toBe(5);
  });

  it('fails a page that moved, is missing or has no title and heading', () => {
    const moved = { ...good, finalPath: '/vouchers' };
    expect(judge(entry('/gutschein/family/', 50), moved, null)).toEqual(['redirected:/vouchers']);
    const missing = measure('<p>Not found</p>', 404, 'http://x.test/agb');
    expect(judge(entry('/agb/', 50), missing, null)).toEqual(['status:404', 'no_title', 'no_h1']);
  });
});

describe('checking a whole inventory', () => {
  const inventory = inventorySchema.parse({
    generatedAt: '2026-09-27',
    origin: 'https://old.example',
    urls: [
      { ...entry('/', 10), title: 'Home' },
      entry('/a/', 100),
      entry('/b/', 100),
      { ...entry('/gone/', 100), disposition: 'delete' },
    ],
  });

  it('checks only what must survive, and counts each failure once', async () => {
    const result = await checkInventory(inventory, (path) => {
      const html =
        path === '/'
          ? page('Home', 'Start', words(10))
          : path === '/a/'
            ? page('A', 'Seite A', words(100))
            : page('B', 'Start', words(100));
      return Promise.resolve({ html, status: 200, finalUrl: `http://new.test${path}` });
    });
    expect(result.checked).toBe(3);
    expect(result.failures).toEqual([{ path: '/b/', why: ['homepage'] }]);
  });

  it('counts a page that cannot be fetched as a failure', async () => {
    const result = await checkInventory(inventory, (path) =>
      path === '/'
        ? Promise.resolve({
            html: page('Home', 'Start', ''),
            status: 200,
            finalUrl: 'http://n.test/',
          })
        : Promise.reject(new Error('refused')),
    );
    expect(result.failures.map((failure) => failure.why)).toEqual([
      ['unreachable:refused'],
      ['unreachable:refused'],
    ]);
  });
});
