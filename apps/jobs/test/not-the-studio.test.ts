/**
 * What stands on a page and is not the studio speaking. Each case is markup of
 * the kind the first real website had, with invented people.
 */
import { describe, expect, it } from 'vitest';
import { readHtml } from '../src/functions/onboarding/html.ts';

const page = (body: string, bodyClass = ''): string =>
  `<!doctype html><html><head><title>Studio</title></head><body class="${bodyClass}">${body}</body></html>`;
const read = (body: string, bodyClass = '') =>
  readHtml(page(body, bodyClass), 'https://studio.example/');
const linesOf = (body: string, bodyClass = ''): string[] => read(body, bodyClass).text.split('\n');

const REVIEWS = `
<section class="bg-gray-50 py-16">
  <div><h2>Was unsere Kunden sagen</h2><p>4,9 von 5 Sternen</p></div>
  <div>
    <article><span>EM</span><h3>Erika Mustermann</h3><p>Wir waren begeistert, jeder Euro der 500 € war es wert.</p><footer>Auf Google Maps ansehen</footer></article>
    <article><span>MB</span><h3>Max Beispiel</h3><p>Sehr professionell und freundlich.</p></article>
  </div>
</section>`;

describe('clients’ reviews', () => {
  it('are left out whole: the words, the names under them, and the section’s heading', () => {
    const result = read(
      `<main><h1>Studio Lichtwerk</h1><h2>Familienshooting</h2><p>Eine Stunde im Studio.</p>${REVIEWS}<h2>Kontakt</h2><p>Schreib uns.</p></main>`,
    );
    expect(result.text.split('\n')).toEqual([
      '# Studio Lichtwerk',
      '## Familienshooting',
      'Eine Stunde im Studio.',
      '## Kontakt',
      'Schreib uns.',
    ]);
    expect(result.reviews).toBe(1);
    // Nobody's name and nobody's opinion is kept anywhere.
    expect(result.text).not.toMatch(/Mustermann|Beispiel|begeistert|Sternen|500/);
  });

  it('are left out without a section of their own: the heading and what follows, up to the next heading of its rank', () => {
    const lines = linesOf(`
      <main><h1>Studio</h1><h2>Leistungen</h2><p>Porträts.</p>
      <h2>Kundenstimmen</h2><h3>Erika Mustermann</h3><blockquote>Wunderbar!</blockquote><p>Mehr Bewertungen bei Google</p>
      <h2>Preise</h2><p>Porträt: 120 €</p></main>
      <footer><p>Studio, Beispielstadt</p></footer>`);
    expect(lines).toEqual([
      '# Studio',
      '## Leistungen',
      'Porträts.',
      '## Preise',
      'Porträt: 120 €',
      // The page's own footer follows the reviews on many sites. It is not part of them.
      'Studio, Beispielstadt',
    ]);
  });

  it('stop at the page’s footer when no heading follows them', () => {
    const lines = linesOf(`
      <h1>Studio</h1><h2>Testimonials</h2><p>“Lovely.” – Erika</p>
      <footer><p>hello@studio.example</p></footer>`);
    expect(lines).toEqual(['# Studio', 'hello@studio.example']);
  });

  it('are found by the name of a widget, with no heading at all', () => {
    const result = read(`
      <main><h1>Studio</h1><p>Porträts in Beispielstadt.</p>
      <div class="elementor-widget testimonial-carousel"><p>Erika M.: Einfach toll.</p></div>
      <div id="google-reviews"><p>Max B.: Gerne wieder.</p></div></main>`);
    expect(result.text.split('\n')).toEqual(['# Studio', 'Porträts in Beispielstadt.']);
    expect(result.reviews).toBe(2);
  });

  it('are not found where there are none: a preview is not a review, and a studio may offer "Bewertungsfotos"', () => {
    const result = read(`
      <main><h1>Studio</h1>
      <div class="preview-grid"><p>Ein Blick ins Studio.</p></div>
      <h2>Familienshooting</h2><p>Eine Stunde.</p></main>`);
    expect(result.text).toContain('Ein Blick ins Studio.');
    expect(result.reviews).toBe(0);
  });

  it('never take the page with them: a whole page headed "Bewertungen" keeps its frame', () => {
    const result = read(
      `<main><h1>Bewertungen</h1><p>Das sagen Familien über uns.</p></main><footer><p>Studio</p></footer>`,
    );
    // The top heading of a page is the page. What is left is little, and it is the site's own.
    expect(result.text).toContain('Studio');
  });

  it('do not bring their pictures along', () => {
    const result = read(`
      <main><h1>Studio</h1><img src="/bilder/familie.jpg" alt="Eine Familie lacht im Park" width="1600">
      <section><h2>Reviews</h2><img src="/bilder/erika.jpg" alt="Erika Mustermann lächelt in die Kamera" width="800"><p>Great.</p></section></main>`);
    expect(result.pictures.map((picture) => picture.url)).toEqual([
      'https://studio.example/bilder/familie.jpg',
    ]);
  });
});

describe('the cookie notice', () => {
  const NOTICE = `
    <div class="fixed inset-x-0 bottom-0 z-[999] p-3"><div><p>Cookies &amp; Datenschutz</p>
    <p>Wir verwenden notwendige Cookies, damit die Website funktioniert. Mit deiner Einwilligung nutzen wir außerdem optionale Cookies für Statistik.</p>
    <p>Mehr Infos: <a href="/datenschutz">Datenschutz</a> · <a href="/impressum">Impressum</a></p></div></div>`;

  it('is left out by what it says, when nothing in its markup names it', () => {
    const lines = linesOf(
      `<main><h1>Studio</h1><p>Wir fotografieren Familien.</p></main>${NOTICE}`,
    );
    expect(lines).toEqual(['# Studio', 'Wir fotografieren Familien.']);
  });

  it('is left out by its name', () => {
    const lines = linesOf(`
      <main><h1>Studio</h1><p>Wir fotografieren Familien.</p></main>
      <div id="cookie-law-info-bar"><span>Diese Website nutzt Cookies.</span><a>OK</a></div>
      <div class="cmplz-cookiebanner"><p>Wir respektieren deine Privatsphäre.</p></div>`);
    expect(lines).toEqual(['# Studio', 'Wir fotografieren Familien.']);
  });

  it('does not take the page with it when the page’s body carries a cookie plugin’s class', () => {
    const lines = linesOf(
      `<main><h1>Studio</h1><p>Wir fotografieren Familien.</p></main>`,
      'home cookies-not-set',
    );
    expect(lines).toEqual(['# Studio', 'Wir fotografieren Familien.']);
  });

  it('is not confused with a studio that writes about biscuits', () => {
    const lines = linesOf(
      `<main><h1>Studio</h1><p>Zum Shooting gibt es Kaffee und Cookies.</p></main>`,
    );
    expect(lines).toContain('Zum Shooting gibt es Kaffee und Cookies.');
  });
});

describe('a part a script fills in later', () => {
  it('is dropped and counted: the placeholder is all a reader without scripts gets', () => {
    const result = read(`
      <main><h1>Preise</h1><p>Alle Pakete im Überblick.</p>
      <section><p>Pakete werden geladen…</p></section>
      <section><p>Portfolio wird geladen...</p></section>
      <p>Loading…</p></main>`);
    expect(result.text.split('\n')).toEqual(['# Preise', 'Alle Pakete im Überblick.']);
    expect(result.scriptFilled).toBe(3);
  });

  it('is not seen in a sentence that only uses the word', () => {
    const result = read(
      `<main><h1>Studio</h1><p>Das Auto wird geladen, dann fahren wir zum Shooting im Park los.</p></main>`,
    );
    expect(result.scriptFilled).toBe(0);
    expect(result.text).toContain('Das Auto wird geladen');
  });
});

describe('things set side by side', () => {
  it('stay apart: two links are two things, and so are two parts of a heading', () => {
    const lines = linesOf(`
      <main><h1><span>Studio-Fotografie</span><span>präzise &amp; planbar</span></h1>
      <p><a href="/gutscheine">Gutschein verschenken</a><a href="/kontakt">Beratung anfragen</a></p>
      <p>Mehr dazu <a href="/preise">hier</a>.</p></main>`);
    expect(lines).toEqual([
      '# Studio-Fotografie präzise & planbar',
      'Gutschein verschenken Beratung anfragen',
      // A link inside a sentence keeps its full stop next to it.
      'Mehr dazu hier.',
    ]);
  });
});
