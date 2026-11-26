import { describe, expect, it } from 'vitest';
import { outlineFragment, outlinePage } from '../src/functions/migration/outline.ts';

// An invented page in the old site's shape: a header, the content, a reviews
// section after it, a footer and a cookie notice.
const page = `<!doctype html><html lang="de"><head><title>Babyfotos | Studio</title>
<meta name="description" content="Babyfotos in Wien.">
<link rel="alternate" hreflang="en" href="/en/baby/"><link rel="alternate" hreflang="de" href="/babyfotos/">
</head><body><div id="root">
<header><nav><a href="/">Start</a><a href="/preise/">Preise</a></nav></header>
<main>
  <h1>Babyfotos in Wien</h1><p>Entspannt im <strong>Studio</strong>.</p>
  <h2>Ablauf</h2><ul><li>Eine Stunde</li><li>Zwei <a href="/preise/">Pakete</a></li></ul>
  <button type="button">In den Warenkorb</button>
  <div><button type="button"><span>Wie lange dauert es?</span></button><div><p>Eine Stunde.</p></div></div>
</main>
<section><div><h2>Was unsere Kunden sagen</h2>
  <div class="grid">
    <div><div>A</div><h3>Erfundene Person</h3><div>vor 2 Monaten</div><p>Ganz wunderbare Bilder, wir kommen sicher wieder und empfehlen das Studio.</p><a href="https://g.page/x">Auf Google ansehen</a></div>
    <div><div>B</div><h3>Noch Jemand</h3><div>vor 3 Monaten</div><p>Sehr entspannt, auch mit einem kleinen Kind, und die Bilder sind schön.</p><a href="https://g.page/x">Auf Google ansehen</a></div>
  </div></div></section>
<footer><h3>Kontakt</h3><p>Beispielgasse 1, Wien</p><a href="mailto:studio@example.invalid">E-Mail</a></footer>
<div class="cookie-consent"><p>Wir verwenden Cookies.</p><button>Alle akzeptieren</button></div>
</div><script>gtag('config', 'G-ABCD1234')</script></body></html>`;

describe('reading a page the old site served', () => {
  const outline = outlinePage(page, 'baby');

  it('keeps the page and its facts, without its header, footer, buttons and cookie notice', () => {
    expect(outline.title).toBe('Babyfotos | Studio');
    expect(outline.description).toBe('Babyfotos in Wien.');
    expect(outline.alternates).toContainEqual({ language: 'de', href: '/babyfotos/' });
    expect(outline.menu).toEqual(['/', '/preise/']);
    expect(outline.analyticsId).toBe('G-ABCD1234');
    const text = JSON.stringify(outline.lines);
    expect(text).not.toContain('Warenkorb');
    expect(text).not.toContain('Cookies');
    expect(text).not.toContain('Beispielgasse');
    expect(outline.lines[0]).toEqual({ kind: 'h1', spans: [{ text: 'Babyfotos in Wien' }] });
    expect(outline.lines[1]).toEqual({
      kind: 'p',
      spans: [{ text: 'Entspannt im ' }, { text: 'Studio', bold: true }, { text: '.' }],
    });
    expect(outline.lines).toContainEqual({
      kind: 'li',
      list: 0,
      ordered: false,
      spans: [{ text: 'Zwei ' }, { text: 'Pakete', href: '/preise/' }],
    });
    expect(outline.lines).toContainEqual({
      kind: 'question',
      spans: [{ text: 'Wie lange dauert es?' }],
    });
  });

  it('sets the reviews apart, with who said what and when, and leaves a slot', () => {
    expect(outline.lines).toContainEqual({
      kind: 'reviews',
      slot: 'baby-1',
      heading: 'Was unsere Kunden sagen',
    });
    expect(JSON.stringify(outline.lines)).not.toContain('Erfundene Person');
    expect(outline.reviews).toEqual([
      {
        slot: 'baby-1',
        heading: 'Was unsere Kunden sagen',
        source: 'google',
        items: [
          expect.objectContaining({ author: 'Erfundene Person', context: 'vor 2 Monaten' }),
          expect.objectContaining({ author: 'Noch Jemand', context: 'vor 3 Monaten' }),
        ],
      },
    ]);
  });

  it('reads the footer on its own, for the new site', () => {
    expect(outline.footer.map((line) => line.kind)).toEqual(['h3', 'p', 'p']);
  });

  it('reads a fragment of stored HTML, such as a blog post', () => {
    expect(outlineFragment('<h2>Tipps</h2><p>Erstens <em>ruhig</em>.</p>')).toEqual([
      { kind: 'h2', spans: [{ text: 'Tipps' }] },
      { kind: 'p', spans: [{ text: 'Erstens ' }, { text: 'ruhig', italic: true }, { text: '.' }] },
    ]);
  });
});
