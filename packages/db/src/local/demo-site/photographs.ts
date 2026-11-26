/**
 * The photographs of the demo studios, on machines that have them.
 *
 * Matt supplied sample photographs he holds releases for (plan decision 28).
 * The files are never in the repository: they lie in `.local/sample-photos/`
 * on his machine, one folder per studio. This list says which file takes the
 * place of which drawn picture on a studio's pages, and what it shows.
 *
 * Without the files nothing changes: CI and the smoke suite keep the drawn
 * landscapes, so a test run is the same everywhere.
 */
type Language = 'de' | 'en';

export interface DemoPhotograph {
  /** The file's name in `.local/sample-photos/<the studio's slug>/`. */
  file: string;
  /** The drawn picture whose place it takes on the pages. Left out, it only joins the library. */
  standsFor?: string;
  /** What it shows, in each language the studio's pages are written in. */
  alt: Partial<Record<Language, string>> & { en: string };
}

export const demoPhotographs = {
  /** Atelier Nord: families, babies, expecting parents and people at work. */
  a: [
    {
      file: 'family-running.jpg',
      standsFor: 'dunes-wide',
      alt: {
        de: 'Zwei kleine Kinder laufen lachend an den Händen ihrer Eltern durchs Studio',
        en: 'Two small children run through the studio laughing, holding their parents’ hands',
      },
    },
    {
      file: 'family-in-yellow.jpg',
      standsFor: 'meadow-landscape',
      alt: {
        de: 'Eltern und zwei Kinder in Gelb, das jüngere liegt lachend quer über allen',
        en: 'Parents and two children in yellow, the younger one lying across them all, laughing',
      },
    },
    {
      file: 'business-portrait.jpg',
      standsFor: 'ridge-landscape',
      alt: {
        de: 'Porträt eines Mannes mit kurzem Bart im weißen Hemd, er lächelt in die Kamera',
        en: 'Portrait of a man with a short beard in a white shirt, smiling at the camera',
      },
    },
    {
      file: 'maternity-veil.jpg',
      standsFor: 'coast-landscape',
      alt: {
        de: 'Schwangere Frau in Weiß hält lächelnd ihren Bauch, hinter ihr weht ein Tuch',
        en: 'A pregnant woman in white holds her belly and smiles, a veil flowing behind her',
      },
    },
    {
      file: 'newborn-asleep.jpg',
      standsFor: 'mist-square',
      alt: {
        de: 'Neugeborenes schläft auf einer weißen Decke mit rosa Punkten',
        en: 'A newborn asleep on a white blanket with pink dots',
      },
    },
    {
      file: 'boys-jumping.jpg',
      standsFor: 'birch-portrait',
      alt: {
        de: 'Fünf Jungen in bunten Hemden springen und tanzen im weißen Studio',
        en: 'Five boys in bright shirts jump and dance in the white studio',
      },
    },
    {
      file: 'rainbow-scarf.jpg',
      standsFor: 'valley-wide',
      alt: {
        de: 'Zwei Kinder lassen ein regenbogenfarbenes Tuch zwischen sich fliegen',
        en: 'Two children let a rainbow-coloured scarf fly between them',
      },
    },
    {
      file: 'baby-crawling.jpg',
      standsFor: 'lake-tall',
      alt: {
        de: 'Baby mit Schleife im Haar krabbelt auf die Kamera zu',
        en: 'A baby with a bow in its hair crawls towards the camera',
      },
    },
    {
      file: 'business-on-the-phone.jpg',
      standsFor: 'harbour-landscape',
      alt: {
        de: 'Mann im weißen Hemd telefoniert lächelnd neben einem Flipchart',
        en: 'A man in a white shirt smiles while talking on the phone beside a flip chart',
      },
    },
    {
      file: 'father-and-baby.jpg',
      standsFor: 'tide-portrait',
      alt: {
        de: 'Vater küsst sein Baby auf die Stirn, das Baby trägt ein Haarband mit rosa Blüte',
        en: 'A father kisses his baby’s forehead; the baby wears a headband with a pink flower',
      },
    },
    {
      file: 'heart-on-belly.jpg',
      standsFor: 'sun-square',
      alt: {
        de: 'Zwei Händepaare formen ein Herz auf einem Babybauch im Blümchenkleid',
        en: 'Two pairs of hands form a heart on a pregnant belly in a floral dress',
      },
    },
    {
      file: 'toddler-blowing-a-kiss.jpg',
      standsFor: 'field-tall',
      alt: {
        de: 'Kleinkind im Blümchenkleid wirft mit beiden Händen eine Kusshand',
        en: 'A toddler in a floral dress blows a kiss with both hands',
      },
    },
    {
      file: 'mother-and-children.jpg',
      standsFor: 'shore-wide',
      alt: {
        de: 'Mutter mit Tochter und Sohn eng aneinandergeschmiegt, der Sohn lacht über ihnen',
        en: 'A mother with her daughter and son cuddled close, the son laughing above them',
      },
    },
    {
      file: 'portrait-with-glasses.jpg',
      standsFor: 'dusk-portrait',
      alt: {
        de: 'Porträt einer Frau mit Brille und kurzem braunem Haar in blauer Bluse',
        en: 'Portrait of a woman with glasses and short brown hair in a blue blouse',
      },
    },
    {
      file: 'maternity-floral-dress.jpg',
      alt: {
        de: 'Schwangere Frau im blauen Blümchenkleid blickt lächelnd auf ihren Bauch',
        en: 'A pregnant woman in a blue floral dress looks down at her belly, smiling',
      },
    },
    {
      file: 'baby-in-tulle.jpg',
      alt: {
        de: 'Baby in Tüllrock und weißer Jacke sitzt lachend auf dem Boden',
        en: 'A baby in a tulle skirt and a white jacket sits on the floor, laughing',
      },
    },
  ],
  /** Harbour Light: portraits and families. */
  b: [
    {
      file: 'friends-laughing.jpg',
      standsFor: 'shore-wide',
      alt: { en: 'Two young women in black tops laugh together' },
    },
    {
      file: 'ballroom-couple.jpg',
      standsFor: 'harbour-landscape',
      alt: { en: 'A couple in ballroom dress dance, her pale blue skirt swirling' },
    },
    {
      file: 'dancer.jpg',
      standsFor: 'dusk-portrait',
      alt: { en: 'A dancer in red trousers arches backwards, arms outstretched' },
    },
    {
      file: 'portrait-with-curls.jpg',
      standsFor: 'lake-tall',
      alt: { en: 'Portrait of a young woman with curly brown hair, looking over her shoulder' },
    },
    {
      file: 'woman-and-dog.jpg',
      standsFor: 'coast-landscape',
      alt: { en: 'A laughing woman beside a black, white and tan dog' },
    },
    {
      file: 'mother-and-sons.jpg',
      standsFor: 'tide-portrait',
      alt: { en: 'A mother kissed on both cheeks by two of her sons, the third smiling in front' },
    },
    {
      file: 'girls-hand-in-hand.jpg',
      standsFor: 'sun-square',
      alt: { en: 'Two small girls in patterned dresses hold hands' },
    },
    {
      file: 'couple-close.jpg',
      standsFor: 'ridge-landscape',
      alt: { en: 'A couple, heads together, smile at the camera' },
    },
    {
      file: 'family-of-four.jpg',
      standsFor: 'meadow-landscape',
      alt: { en: 'Parents and two small children cuddle together, laughing' },
    },
    {
      file: 'family-with-dogs.jpg',
      standsFor: 'birch-portrait',
      alt: { en: 'Four people sit on the studio floor with their two dogs' },
    },
    {
      file: 'couple-looking.jpg',
      alt: { en: 'A woman and a man in dark blue look at each other, smiling' },
    },
    {
      file: 'mother-and-daughter.jpg',
      alt: { en: 'Two women, one older and one younger, cheek to cheek and smiling' },
    },
    {
      file: 'family-pointing.jpg',
      alt: { en: 'A family of four on the studio floor, the daughter pointing upwards' },
    },
    {
      file: 'father-and-son-laughing.jpg',
      alt: { en: 'A man and a small boy laugh at the camera, a woman laughing behind them' },
    },
  ],
} as const satisfies Record<'a' | 'b', readonly DemoPhotograph[]>;

/** A photograph that is in a studio's library, ready to stand in for a drawn picture. */
export interface PlacedPhotograph {
  /** The name a block uses for it. */
  ref: string;
  alt: DemoPhotograph['alt'];
}

/**
 * A page's blocks with photographs in place of the drawn pictures they stand
 * in for, described in the page's language. A drawn picture nobody stands in
 * for stays as it is.
 */
export function withPhotographs(
  value: unknown,
  locale: string,
  placed: ReadonlyMap<string, PlacedPhotograph>,
): unknown {
  if (Array.isArray(value)) return value.map((item) => withPhotographs(item, locale, placed));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  if (record.source === 'demo' && typeof record.name === 'string') {
    const photograph = placed.get(record.name);
    if (photograph === undefined) return value;
    const alt = locale === 'de' ? (photograph.alt.de ?? photograph.alt.en) : photograph.alt.en;
    return { source: 'library', ref: photograph.ref, alt };
  }
  return Object.fromEntries(
    Object.entries(record).map(([key, inner]) => [key, withPhotographs(inner, locale, placed)]),
  );
}
