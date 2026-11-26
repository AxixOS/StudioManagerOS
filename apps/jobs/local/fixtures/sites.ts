/**
 * Invented websites for the reader to read: one studio's site as a studio
 * would have it, and five that cannot be read, each for a different reason.
 * Tests, the smoke suite and `pnpm dev` serve them on this machine, so
 * onboarding can be tried without touching anybody's real website.
 *
 * Everything here is made up: the studio, its prices, its clients, its address
 * (a reserved `.example` name) and its telephone number (a range set aside for
 * fiction). The pictures are the drawn demo landscapes, never a photograph.
 *
 * The studio's site also carries what the first real website the reader met
 * carried, each of which once got past a rule: its clients' reviews under their
 * names, a cookie notice that nothing in the markup names, a voucher banner on
 * every page, a part a script fills in later, and two buttons with nothing
 * between them. And what the second one carried: the studio's name as the
 * description of photograph after photograph, and a credit towards an order,
 * which names an amount and is not a price.
 */
export interface FixturePage {
  status?: number;
  type?: string;
  body: string;
}

export interface FixtureSite {
  /** What it stands for, for the list `pnpm dev` prints. */
  about: string;
  robots?: string;
  /** Every request gets this, robots.txt included. */
  always?: FixturePage;
  pages?: Record<string, FixturePage>;
}

/** The drawn pictures a fixture page shows, served as JPEGs of this width. */
export const FIXTURE_PICTURES = {
  'familie.jpg': { drawing: 'meadow-landscape', width: 1600 },
  'studio.jpg': { drawing: 'birch-portrait', width: 1200 },
  'baby.jpg': { drawing: 'mist-square', width: 1400 },
  'portrait.jpg': { drawing: 'dusk-portrait', width: 1200 },
  'park.jpg': { drawing: 'valley-wide', width: 1800 },
  // Three that the site describes with the same words, its own name: no description at all.
  'wand-1.jpg': { drawing: 'coast-landscape', width: 900 },
  'wand-2.jpg': { drawing: 'ridge-landscape', width: 900 },
  'wand-3.jpg': { drawing: 'harbour-landscape', width: 900 },
  // Too small to be a photograph of anybody's work: the reader must leave it.
  'vorschau.jpg': { drawing: 'sun-square', width: 240 },
} as const;

const page = (title: string, main: string): FixturePage => ({
  body: `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="theme-color" content="#A5442B">
<style>
  body { font-family: sans-serif; color: #2b2b2b; background: #ffffff; }
  a, .button { color: #A5442B; }
  .button { background: #A5442B; color: #ffffff; }
  footer { border-top: 2px solid #A5442B; }
</style>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"LocalBusiness","name":"Lichtwerk Fotostudio",
 "address":{"@type":"PostalAddress","addressLocality":"Beispielstadt"},
 "telephone":"+49 30 23125 441","email":"hallo@lichtwerk.example"}
</script>
</head>
<body>
<header>
  <img class="logo" src="/bilder/logo.svg" alt="Lichtwerk Logo" width="120">
  <nav>
    <a href="/">Start</a> <a href="/leistungen">Leistungen</a> <a href="/preise">Preise</a>
    <a href="/ueber-uns">Über uns</a> <a href="/kontakt">Kontakt</a>
  </nav>
</header>
<main>
${main}
</main>
<footer>
  <h3>Sichern Sie sich einen Gutschein im Wert von 50 € für Ihr nächstes Shooting.</h3>
  <p>Lichtwerk Fotostudio, Beispielstadt. <a href="mailto:hallo@lichtwerk.example">hallo@lichtwerk.example</a></p>
  <p><a href="/intern/kalender">Intern</a> · <a href="/impressum">Impressum</a> ·
     <a href="https://social.example/lichtwerk">Instagram</a></p>
</footer>
<div class="fixed inset-x-0 bottom-0"><div>
  <p>Cookies &amp; Datenschutz</p>
  <p>Wir verwenden notwendige Cookies, damit die Website funktioniert. Mit Ihrer Einwilligung nutzen wir außerdem optionale Cookies für Statistik.</p>
</div></div>
<script>window.dataLayer = [];</script>
</body>
</html>`,
});

const lichtwerk: FixtureSite = {
  about: 'a family studio with services, three stated prices, photographs and reviews',
  robots: 'User-agent: *\nDisallow: /intern/\n',
  pages: {
    '/': page(
      'Lichtwerk Fotostudio – Familienfotos in Beispielstadt',
      `<h1>Lichtwerk Fotostudio</h1>
<p>Wir fotografieren Familien, Neugeborene und Menschen im Beruf, mitten in Beispielstadt.</p>
<p>Unser Studio liegt im Dachgeschoss einer alten Druckerei, und das Licht ist dort den ganzen Tag weich.</p>
<img src="/bilder/familie.jpg" alt="Eine Familie lacht auf einer Sommerwiese" width="1600" height="1067">
<img src="/bilder/vorschau.jpg" alt="Vorschau" width="240" height="240">
<h2>Familienshooting</h2>
<p>Eine Stunde im Studio oder im Park, für zwei bis acht Personen. Danach gibt es 20 bearbeitete Bilder zur Auswahl.</p>
<h2>Neugeborenen-Shooting</h2>
<p>In den ersten zwei Wochen, in aller Ruhe und im warmen Studio.</p>
<img src="/bilder/baby.jpg" alt="Ein Neugeborenes schläft auf einer weichen Decke" width="1400" height="1400">
<h2>Business-Porträt</h2>
<p>Porträts für Website, Presse und Bewerbung.</p>
<p><a class="button" href="/preise">Preise ansehen</a><a class="button" href="/kontakt">Kontakt aufnehmen</a></p>
<section class="bg-gray-50 py-16">
  <div><h2>Was unsere Kunden sagen</h2></div>
  <div>
    <div><span>AB</span><h3>Anna Beispiel</h3><p>Die 500 Euro für unsere große Familie waren es wert.</p><a href="https://maps.example/lichtwerk">Auf Google Maps ansehen</a></div>
    <div><span>JM</span><h3>Jonas Muster</h3><p>Sehr geduldig mit unseren drei Kindern.</p><a href="https://maps.example/lichtwerk">Auf Google Maps ansehen</a></div>
  </div>
</section>`,
    ),
    '/leistungen': page(
      'Leistungen – Lichtwerk Fotostudio',
      `<h1>Leistungen</h1>
<h2>Familienshooting</h2>
<p>Eine Stunde im Studio oder im Park, für zwei bis acht Personen.</p>
<img src="/bilder/park.jpg" width="1800" height="900">
<h2>Neugeborenen-Shooting</h2>
<p>In den ersten zwei Wochen, in aller Ruhe und im warmen Studio.</p>
<h2>Business-Porträt</h2>
<p>Porträts für Website, Presse und Bewerbung.</p>
<img src="/bilder/portrait.jpg" alt="Porträt einer Frau im Abendlicht" width="1200" height="1800">
<section><p>Pakete werden geladen…</p></section>`,
    ),
    '/preise': page(
      'Preise – Lichtwerk Fotostudio',
      `<h1>Preise</h1>
<p>Alle Preise in Euro, inklusive Umsatzsteuer.</p>
<ul>
  <li>Familienshooting: 290 €</li>
  <li>Neugeborenen-Shooting ab 340,00 €</li>
</ul>
<table>
  <tr><td>Business-Porträt für Teams</td><td>ab 1.890 Euro</td></tr>
</table>
<p>Zu jedem Shooting gibt es eine Gutschrift über 30 € auf die Bestellung von Abzügen.</p>
<p>Seit 2014 haben wir mehr als 1.400 Familien fotografiert.</p>`,
    ),
    '/ueber-uns': page(
      'Über uns – Lichtwerk Fotostudio',
      `<h1>Über uns</h1>
<p>Wir sind zu zweit und nehmen uns Zeit, bevor wir die Kamera in die Hand nehmen.</p>
<blockquote>Die Beispielstädter Zeitung schrieb: „Für 500 Euro bekommt man hier mehr als anderswo.“</blockquote>
<img src="/bilder/studio.jpg" alt="Das Studio unter dem Dach mit großen Fenstern" width="1200" height="1800">
<img src="/bilder/wand-1.jpg" alt="Lichtwerk Fotostudio Beispielstadt" width="900" height="600">
<img src="/bilder/wand-2.jpg" alt="Lichtwerk Fotostudio Beispielstadt" width="900" height="600">
<img src="/bilder/wand-3.jpg" alt="Lichtwerk  Fotostudio Beispielstadt" width="900" height="600">`,
    ),
    '/kontakt': page(
      'Kontakt – Lichtwerk Fotostudio',
      `<h1>Kontakt</h1>
<p>Schreib uns an hallo@lichtwerk.example oder ruf an: +49 30 23125 441.</p>`,
    ),
    '/intern/kalender': page('Intern', '<h1>Interner Kalender</h1><p>Nicht für Besucher.</p>'),
    '/impressum': page(
      'Impressum',
      '<h1>Impressum</h1><p>Lichtwerk Fotostudio, Beispielstadt.</p>',
    ),
  },
};

export const FIXTURE_SITES = {
  lichtwerk,
  /** The server answers every reader like ours with "forbidden". */
  blocked: {
    about: 'a site that turns every reader away (403)',
    always: { status: 403, body: '<h1>403 Forbidden</h1>' },
  },
  /** The site asks robots to stay out of all of it. */
  private: {
    about: 'a site whose robots.txt closes it to robots',
    robots: 'User-agent: *\nDisallow: /\n',
    pages: { '/': page('Privat', '<h1>Privat</h1><p>Nur für Gäste.</p>') },
  },
  /** A page with almost nothing on it. */
  empty: {
    about: 'a site with almost no text',
    pages: { '/': { body: '<!doctype html><title>Bald</title><body><p>Bald mehr.</p></body>' } },
  },
  /** An empty frame that scripts would fill in a browser. */
  scripted: {
    about: 'a site that only exists once a browser has run its scripts',
    pages: {
      '/': {
        body: `<!doctype html><html><head><title>Studio App</title></head><body>
<div id="root"></div>
<script src="/assets/vendor.js"></script><script src="/assets/app.js"></script><script src="/assets/chunk.js"></script>
</body></html>`,
      },
    },
  },
  /** Not a website at all. */
  download: {
    about: 'an address that answers with a file, not a page',
    pages: { '/': { type: 'application/pdf', body: '%PDF-1.7 not really' } },
  },
} as const satisfies Record<string, FixtureSite>;

export type FixtureName = keyof typeof FIXTURE_SITES;
