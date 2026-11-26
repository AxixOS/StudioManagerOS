/**
 * The website reader against the fixture sites: what it brings back from a
 * studio's site, what it leaves alone, and the exact reason when it cannot
 * read one. Then the whole way from a site to confirmed facts, with the
 * stand-in model and the guard.
 */
import { createAi, standInModel } from '@studio/ai';
import { confirm } from '@studio/core/onboarding';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureSites, type FixtureSites } from '../local/fixtures/server.ts';
import { describedBy } from '../src/functions/onboarding/pictures.ts';
import { readSite } from '../src/functions/onboarding/reader.ts';
import { createFetcher, type Fetcher } from '../src/outbound/fetcher.ts';

const ROBOTS_NAME = 'studio-reader-test';
let fixtures: FixtureSites;
let fetcher: Fetcher;

beforeAll(async () => {
  fixtures = await startFixtureSites();
  fetcher = createFetcher({
    userAgent: `${ROBOTS_NAME}/1.0`,
    localHosts: fixtures.env.OUTBOUND_LOCAL_HOSTS.split(','),
  });
});

afterAll(async () => {
  await fetcher.close();
  await fixtures.stop();
});

const read = (url: string) => readSite(fetcher, url, { robotsName: ROBOTS_NAME });

describe('a studio’s site', () => {
  let site: Extract<Awaited<ReturnType<typeof read>>, { outcome: 'read' }>;

  beforeAll(async () => {
    const result = await read(fixtures.url('lichtwerk'));
    if (result.outcome !== 'read')
      throw new Error(`The fixture site was refused: ${result.reason}`);
    site = result;
  });

  const pageAt = (path: string) => {
    const found = site.pages.find((page) => new URL(page.url).pathname === path);
    if (found === undefined) throw new Error(`${path} was not read.`);
    return found;
  };

  it('is read page by page, staying on the site and out of what robots are asked to leave', () => {
    expect(site.pages.map((page) => new URL(page.url).pathname).sort()).toEqual([
      '/',
      '/kontakt',
      '/leistungen',
      '/preise',
      '/ueber-uns',
    ]);
    // /intern/ is closed in robots.txt: counted, and never asked for.
    expect(site.skipped).toBe(1);
    const asked = fixtures.requests.filter((request) => request.startsWith('lichtwerk '));
    expect(asked).toContain('lichtwerk /robots.txt');
    expect(asked).not.toContain('lichtwerk /intern/kalender');
    // The legal page says nothing about what the studio does, and the link to another site leads away.
    expect(asked).not.toContain('lichtwerk /impressum');
    expect(fixtures.requests.some((request) => request.includes('social'))).toBe(false);
  });

  it('becomes text with its headings and list items marked', () => {
    const home = pageAt('/');
    expect(home.title).toBe('Lichtwerk Fotostudio – Familienfotos in Beispielstadt');
    const lines = home.text.split('\n');
    expect(lines).toContain('# Lichtwerk Fotostudio');
    expect(lines).toContain('## Familienshooting');
    expect(lines).toContain(
      'Wir fotografieren Familien, Neugeborene und Menschen im Beruf, mitten in Beispielstadt.',
    );
    // What the page states about the business in its structured data comes first.
    expect(lines.slice(0, 4)).toEqual([
      'Lichtwerk Fotostudio',
      'Beispielstadt',
      '+49 30 23125 441',
      'hallo@lichtwerk.example',
    ]);
    // The menu, the styles and the scripts are not text.
    expect(home.text).not.toMatch(/dataLayer|font-family|Leistungen Preise/);
  });

  it('marks what stands in a quotation: somebody else’s words are not the studio’s', () => {
    const lines = pageAt('/ueber-uns').text.split('\n');
    expect(lines).toContain(
      '> Die Beispielstädter Zeitung schrieb: „Für 500 Euro bekommt man hier mehr als anderswo.“',
    );
    // Only the quotation is marked, not what stands around it.
    expect(lines.filter((line) => line.startsWith('> '))).toHaveLength(1);
  });

  it('leaves the clients’ reviews out: no name and no opinion is kept, and the page says so in a count', () => {
    const everything = site.pages.map((page) => page.text).join('\n');
    expect(everything).not.toMatch(
      /Anna Beispiel|Jonas Muster|waren es wert|geduldig|Kunden sagen/,
    );
    // One page has reviews. The rest of that page is all there.
    expect(site.reviews).toBe(1);
    expect(pageAt('/').text).toContain('## Business-Porträt');
    expect(pageAt('/').text.split('\n')).toContain('Preise ansehen Kontakt aufnehmen');
  });

  it('leaves the cookie notice out, though nothing in its markup names it', () => {
    const everything = site.pages.map((page) => page.text).join('\n');
    expect(everything).not.toMatch(/Cookies|Einwilligung/);
  });

  it('counts the page on which a script would fill in a part, and keeps no placeholder', () => {
    expect(site.scripted).toBe(1);
    expect(pageAt('/leistungen').text).not.toContain('geladen');
  });

  it('keeps a price on the line that states it, in a list and in a table', () => {
    const lines = pageAt('/preise').text.split('\n');
    expect(lines).toContain('- Familienshooting: 290 €');
    expect(lines).toContain('- Neugeborenen-Shooting ab 340,00 €');
    expect(lines).toContain('Business-Porträt für Teams ab 1.890 Euro');
  });

  it('brings back the photographs with what the site says they show, and no logo or thumbnail', () => {
    const names = site.pictures.map((picture) => new URL(picture.url).pathname).sort();
    expect(names).toEqual([
      '/bilder/baby.jpg',
      '/bilder/familie.jpg',
      '/bilder/park.jpg',
      '/bilder/portrait.jpg',
      '/bilder/studio.jpg',
      '/bilder/wand-1.jpg',
      '/bilder/wand-2.jpg',
      '/bilder/wand-3.jpg',
    ]);
    const altOf = (name: string) =>
      site.pictures.find((picture) => picture.url.endsWith(name))?.alt;
    expect(altOf('familie.jpg')).toBe('Eine Familie lacht auf einer Sommerwiese');
    // The site gave this one no description. None is made up for it.
    expect(altOf('park.jpg')).toBe('');
  });

  it('gives no description to photographs the site describes with its own name, one after the other', () => {
    // The reader brings back what the site says. That the same words on three photographs
    // describe none of them is decided where a description is taken, from all of them at once.
    const all = site.pictures.map((picture) => picture.alt);
    const named = all.filter((alt) => /Lichtwerk\s+Fotostudio Beispielstadt/.test(alt));
    expect(named).toHaveLength(3);
    for (const alt of named) expect(describedBy(alt, all)).toBeNull();
    expect(describedBy('Eine Familie lacht auf einer Sommerwiese', all)).not.toBeNull();
  });

  it('keeps the line about a credit as the site wrote it: it is the guard that knows it is no price', () => {
    expect(pageAt('/preise').text).toContain('Gutschrift über 30 €');
  });

  it('notes the colour the site uses for itself', () => {
    expect(site.colours[0]).toBe('#A5442B');
  });

  it('leads, with the stand-in model and the guard, to the site’s services and exactly its stated prices', async () => {
    const ai = createAi({
      model: standInModel(),
      ledger: { budgetLeft: () => Promise.resolve(true), record: () => Promise.resolve() },
    });
    const answer = await ai.run('onboarding.extract-services', {
      studioId: 'reader-test',
      payer: 'platform',
      input: { pages: site.pages },
    });
    if (answer.status !== 'ok') throw new Error(answer.status);
    const { facts, leftOut } = confirm(answer.output, site.pages);
    expect(leftOut).toEqual({ services: 0, prices: 0, details: 0 });
    expect(facts.language).toBe('de');
    expect(facts.studioName).toBe('Lichtwerk Fotostudio');
    expect(facts.email).toBe('hallo@lichtwerk.example');
    expect(
      facts.services.map((service) => [
        service.name,
        service.prices.map((price) => `${price.kind} ${String(price.amountMinor)}`),
      ]),
    ).toEqual([
      ['Familienshooting', ['fixed 29000']],
      ['Neugeborenen-Shooting', ['from 34000']],
      ['Business-Porträt', ['from 189000']],
    ]);
    // 500 (a client's remark), 2014 (a year), 1.400 (families) and 20 (pictures) are on the site. None is a price.
    const amounts = JSON.stringify(facts).match(/"amountMinor":\d+/g);
    expect(amounts).toEqual(['"amountMinor":29000', '"amountMinor":34000', '"amountMinor":189000']);
  });
});

describe('a site that cannot be read', () => {
  it.each([
    ['blocked', 'turned_away'],
    ['private', 'robots'],
    ['scripted', 'script_built'],
    ['download', 'not_a_website'],
  ] as const)('%s: refused as %s', async (name, reason) => {
    expect(await read(fixtures.url(name))).toEqual({ outcome: 'refused', reason });
  });

  it('is left alone when its robots.txt says so: not one page is asked for', async () => {
    await read(fixtures.url('private'));
    const asked = fixtures.requests.filter((request) => request.startsWith('private '));
    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked)).toEqual(new Set(['private /robots.txt']));
  });

  it('is unreachable when nothing listens, and not public when it is this machine', async () => {
    expect(await read('http://nobody-home.invalid/')).toEqual({
      outcome: 'refused',
      reason: 'unreachable',
    });
    expect(await read('http://127.0.0.1:1/')).toEqual({ outcome: 'refused', reason: 'not_public' });
    expect(await read('http://169.254.169.254/latest/meta-data/')).toEqual({
      outcome: 'refused',
      reason: 'not_public',
    });
  });

  it('is read all the same when it has almost nothing on it: how little is too little is not the reader’s call', async () => {
    const result = await read(fixtures.url('empty'));
    expect(result).toMatchObject({ outcome: 'read', skipped: 0 });
    if (result.outcome === 'read')
      expect(result.pages.map((page) => page.text)).toEqual(['Bald mehr.']);
  });
});
