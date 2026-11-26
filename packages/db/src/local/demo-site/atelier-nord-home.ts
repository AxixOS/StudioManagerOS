/**
 * Atelier Nord (demo): the homepage in German and in English, and the page
 * about the studio. Every name, figure and quotation here is invented.
 */
import { bold, h, p, picture, text, ul, type DemoPage } from './build.ts';

const SAMPLE = '(Beispielbild)';

export const atelierNordHome: DemoPage[] = [
  {
    key: 'home',
    locale: 'de',
    path: '/',
    navOrder: null,
    title: 'Startseite',
    seoTitle: 'Atelier Nord (Demo) – Fotostudio für Familien, Paare und Business',
    seoDescription:
      'Ein erfundenes Fotostudio. Es zeigt, wie eine Studio-Website auf dieser Plattform aussieht: aus Blöcken gebaut, in den Farben des Studios.',
    blocks: [
      {
        type: 'hero',
        id: 'start',
        eyebrow: 'Fotostudio in Beispielstadt',
        heading: 'Bilder, die bleiben',
        text: 'Ruhige Shootings bei natürlichem Licht, für Familien, Paare und Unternehmen. Atelier Nord ist ein erfundenes Studio: Diese Seite zeigt, wie Ihre eigene aussehen kann.',
        image: picture('dunes-wide', `Dünen im warmen Abendlicht ${SAMPLE}`),
        actions: [
          { label: 'Preise ansehen', href: '/preise' },
          { label: 'Zum Portfolio', href: '/portfolio' },
        ],
      },
      {
        type: 'trust-facts',
        id: 'fakten',
        items: [
          { value: '12', label: 'Jahre Erfahrung' },
          { value: '1.400+', label: 'Shootings' },
          { value: '48 Std.', label: 'bis zur ersten Auswahl' },
          { value: '14 Tage', label: 'bis zu den fertigen Bildern' },
        ],
      },
      {
        type: 'services',
        id: 'leistungen',
        heading: 'Was wir fotografieren',
        intro: 'Drei Arten von Shootings, jedes mit Vorgespräch und Online-Galerie.',
        items: [
          {
            title: 'Familie',
            text: 'Zu Hause, im Studio oder draußen. Ohne gestellte Posen, mit viel Zeit.',
            image: picture('meadow-landscape', `Sommerwiese im Gegenlicht ${SAMPLE}`),
            href: '/fotoshootings',
          },
          {
            title: 'Business',
            text: 'Porträts für Website und Bewerbung, für Einzelne und ganze Teams.',
            image: picture('ridge-landscape', `Bergkette unter klarem Himmel ${SAMPLE}`),
            href: '/fotoshootings/business',
          },
          {
            title: 'Babybauch',
            text: 'Ab der 30. Woche, allein oder zu zweit. Im Studio, in aller Ruhe.',
            image: picture('coast-landscape', `Küste in der Abenddämmerung ${SAMPLE}`),
            href: '/fotoshootings',
          },
        ],
      },
      {
        type: 'image-text',
        id: 'studio',
        heading: 'Ein Studio mit Nordlicht',
        body: text(
          p(
            'Unser Studio liegt im Dachgeschoss einer alten Druckerei. Durch die großen Fenster fällt den ganzen Tag weiches Licht, das Gesichtern schmeichelt.',
          ),
          p('Wer lieber draußen fotografiert wird: Der Stadtpark beginnt direkt hinter dem Haus.'),
        ),
        image: picture('birch-portrait', `Birkenstämme im weichen Licht ${SAMPLE}`),
        imageSide: 'end',
        action: { label: 'Mehr über uns', href: '/ueber-uns' },
      },
      {
        type: 'portfolio',
        id: 'auswahl',
        heading: 'Aus dem Portfolio',
        images: [
          picture('valley-wide', `Tal im Morgenrot ${SAMPLE}`),
          picture('tide-portrait', `Ablaufende Flut im Hochformat ${SAMPLE}`),
          picture('sun-square', `Tiefe Sonne über Hügeln ${SAMPLE}`),
          picture('field-tall', `Feld im Abendlicht ${SAMPLE}`),
          picture('shore-wide', `Weites Ufer bei ruhiger See ${SAMPLE}`),
          picture('mist-square', `Hügel im Morgennebel ${SAMPLE}`),
        ],
      },
      {
        type: 'reviews',
        id: 'stimmen',
        heading: 'Was Kundinnen und Kunden sagen',
        items: [
          {
            quote:
              'Wir haben uns vom ersten Moment an wohlgefühlt. Die Kinder haben gar nicht gemerkt, dass fotografiert wird.',
            author: 'Familie B. (Demo)',
            context: 'Familienshooting',
            source: 'google',
            rating: 5,
          },
          {
            quote: 'Endlich Bewerbungsfotos, auf denen ich mich wiedererkenne.',
            author: 'Jonas K. (Demo)',
            context: 'Business-Porträt',
            source: 'google',
            rating: 5,
          },
          {
            quote:
              'Die Bilder waren nach einer Woche da, und die Auswahl fiel uns schwer. Vielen Dank für diesen Nachmittag.',
            author: 'Mara und Lukas (Demo)',
            context: 'Babybauch-Shooting',
            source: 'direct',
          },
        ],
      },
      {
        type: 'cta',
        id: 'anfrage',
        heading: 'Bereit für Ihr Shooting?',
        text: 'Schreiben Sie uns, was Sie sich vorstellen. Wir melden uns innerhalb eines Werktags.',
        action: { label: 'Termin anfragen', href: 'mailto:hallo@atelier-nord.example' },
        secondaryAction: { label: 'Preise ansehen', href: '/preise' },
      },
    ],
  },
  {
    key: 'home-en',
    locale: 'en',
    path: '/en',
    navOrder: null,
    translationOf: 'home',
    title: 'Home',
    seoTitle: 'Atelier Nord (demo) – photography for families, couples and business',
    seoDescription:
      'An invented photography studio. It shows what a studio website on this platform looks like: built from blocks, in the studio’s own colours.',
    blocks: [
      {
        type: 'hero',
        id: 'top',
        eyebrow: 'Photography studio in Sampletown',
        heading: 'Photographs that last',
        text: 'Calm sessions in natural light, for families, couples and companies. Atelier Nord is an invented studio: this page shows what yours could look like.',
        image: picture('dunes-wide', 'Dunes in warm evening light (sample picture)'),
        actions: [
          { label: 'See prices', href: '/en/prices' },
          { label: 'Write to us', href: 'mailto:hallo@atelier-nord.example' },
        ],
      },
      {
        type: 'trust-facts',
        id: 'facts',
        items: [
          { value: '12', label: 'years of experience' },
          { value: '1,400+', label: 'sessions' },
          { value: '48 h', label: 'until your first selection' },
        ],
      },
      {
        type: 'services',
        id: 'services',
        heading: 'What we photograph',
        items: [
          {
            title: 'Families',
            text: 'At home, in the studio or outdoors. Unposed and unhurried.',
            image: picture(
              'meadow-landscape',
              'A summer meadow against the light (sample picture)',
            ),
          },
          {
            title: 'Business',
            text: 'Portraits for your website and your applications, for one person or a whole team.',
            image: picture(
              'ridge-landscape',
              'A mountain ridge under a clear sky (sample picture)',
            ),
          },
          {
            title: 'Maternity',
            text: 'From week 30, on your own or as a couple. In the studio, unhurried.',
            image: picture('coast-landscape', 'A coastline at dusk (sample picture)'),
          },
        ],
      },
      {
        type: 'cta',
        id: 'enquiry',
        heading: 'Ready for your session?',
        text: 'Tell us what you have in mind. We answer within one working day.',
        action: { label: 'Ask for a date', href: 'mailto:hallo@atelier-nord.example' },
        secondaryAction: { label: 'See prices', href: '/en/prices' },
      },
    ],
  },
  {
    key: 'about',
    locale: 'de',
    path: '/ueber-uns',
    navOrder: 4,
    title: 'Über uns',
    seoTitle: null,
    seoDescription:
      'Wer hinter Atelier Nord steht, wie wir arbeiten und wo Sie uns finden. Ein erfundenes Studio als Beispiel.',
    blocks: [
      {
        type: 'rich-text',
        id: 'geschichte',
        body: text(
          h(2, 'Zwei Menschen, eine Kamera und viel Geduld'),
          p(
            'Atelier Nord gibt es seit 2014. Angefangen haben wir mit Porträts; heute fotografieren wir vor allem Familien, werdende Eltern und Menschen in ihrem Beruf.',
          ),
          p(
            'Uns ist wichtig, dass ein Shooting kein Termin ist, den man hinter sich bringt. ',
            bold('Wir nehmen uns Zeit'),
            ', und wir hören zu, bevor wir die Kamera in die Hand nehmen.',
          ),
          h(3, 'So arbeiten wir'),
          ul(
            'Ein Vorgespräch am Telefon oder im Studio',
            'Ein Shooting ohne Zeitdruck',
            'Eine Online-Galerie zur Auswahl innerhalb von 48 Stunden',
          ),
        ),
      },
      {
        type: 'image-text',
        id: 'ort',
        heading: 'Mitten in Beispielstadt',
        body: text(
          p(
            'Das Studio ist fünf Minuten vom Hauptbahnhof entfernt. Parkplätze gibt es im Hof, einen Aufzug im Haus.',
          ),
        ),
        image: picture('lake-tall', `See unter weitem Himmel ${SAMPLE}`),
        imageSide: 'start',
        action: { label: 'Kontakt und Anfahrt', href: '/kontakt' },
      },
      {
        type: 'trust-facts',
        id: 'zahlen',
        heading: 'In Zahlen',
        items: [
          { value: '2014', label: 'gegründet' },
          { value: '2', label: 'Fotografinnen' },
          { value: '14', label: 'Tage bis zu den fertigen Bildern' },
        ],
      },
    ],
  },
];
