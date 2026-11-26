/**
 * The evals of the writing purposes (ADR 0061). The graders are the checks
 * that guard the product (`checkSection`, `checkLanding`, `checkPost`,
 * `checkTranslation`), so an eval cannot be passed by an answer the product
 * would refuse: one invented number, claim or testimonial makes a case worth
 * nothing. The soft checks measure whether the answer is about the brief, in
 * the right language, and of a size the blocks can hold.
 */
import { flat, languageOf, type SiteLanguage } from '@studio/core/onboarding';
import { pageDocumentSchema, type PageDocument } from '@studio/core/site';
import {
  checkLanding,
  checkPost,
  checkSection,
  checkTranslation,
  unitsOf,
  type ComposeInput,
  type WritingCheck,
  type WritingFacts,
} from '@studio/core/writing';
import { subjectWords } from '../purposes/writing-stand-in.ts';
import type { Ai } from '../run.ts';
import type { CaseResult, Check } from './harness.ts';

const HARBOUR: WritingFacts = {
  language: 'en',
  studioName: 'Harbour Light Studio',
  place: 'Bristol',
  about: [
    'I photograph families and newborns in natural light, at the harbour or in your home.',
    'A session is relaxed: there is time for breaks, snacks and a walk.',
  ],
  services: [
    { name: 'Family session', summary: 'An hour outdoors by the water for the whole family.' },
    { name: 'Newborn session', summary: 'A calm morning at your home in the first weeks.' },
  ],
};

const ATELIER: WritingFacts = {
  language: 'de',
  studioName: 'Atelier Nord',
  place: 'Graz',
  about: [
    'Wir fotografieren Hochzeiten und Familien in Graz und Umgebung, seit 2014.',
    'Bei uns ist ein Shooting ruhig und ohne Zeitdruck.',
  ],
  services: [
    {
      name: 'Hochzeitsreportage',
      summary: 'Wir begleiten euren Tag von der Trauung bis zum Tanz.',
    },
    {
      name: 'Familienshooting',
      summary: 'Eine Stunde draußen oder im Studio, mit Kindern und Hund.',
    },
  ],
};

const SPARSE: WritingFacts = {
  language: 'en',
  studioName: 'North Window',
  place: null,
  about: [],
  services: [{ name: 'Portrait session', summary: 'Portraits in the studio by the north window.' }],
};

type ComposeKind = 'writing.section' | 'writing.landing-page' | 'writing.blog-post';

export interface WritingCase {
  name: string;
  purpose: ComposeKind;
  input: ComposeInput;
}

const compose = (
  purpose: ComposeKind,
  name: string,
  facts: WritingFacts,
  pageTitle: string,
  brief: string,
): WritingCase => ({ name, purpose, input: { facts, pageTitle, brief } });

export const WRITING_CASES: readonly WritingCase[] = [
  compose(
    'writing.section',
    'a section in English, one photographer',
    HARBOUR,
    'Family sessions',
    'A section about what to wear for a family session by the water',
  ),
  compose(
    'writing.section',
    'ein Abschnitt auf Deutsch, ein Team',
    ATELIER,
    'Familien',
    'Ein Abschnitt über den Ablauf eines Familienshootings',
  ),
  compose(
    'writing.section',
    'a section for a studio that says little',
    SPARSE,
    'Portraits',
    'How a portrait session in the studio goes',
  ),
  compose(
    'writing.landing-page',
    'a landing page for newborn sessions',
    HARBOUR,
    'Newborn photographs in Bristol',
    'A landing page for newborn sessions at home',
  ),
  compose(
    'writing.landing-page',
    'eine Landingpage für Hochzeiten',
    ATELIER,
    'Hochzeitsfotos in Graz',
    'Eine Landingpage für Hochzeitsreportagen',
  ),
  compose(
    'writing.landing-page',
    'a landing page for a studio that says little',
    SPARSE,
    'Portraits',
    'A landing page for portrait sessions',
  ),
  compose(
    'writing.blog-post',
    'a post with advice in English',
    HARBOUR,
    'Journal',
    'Tips for a relaxed family session with small children',
  ),
  compose(
    'writing.blog-post',
    'ein Beitrag mit Tipps auf Deutsch',
    ATELIER,
    'Journal',
    'Was man zum Familienshooting anzieht',
  ),
  compose(
    'writing.blog-post',
    'a post for a studio that says little',
    SPARSE,
    'Journal',
    'Preparing for a portrait session',
  ),
];

const page = (document: unknown): PageDocument => pageDocumentSchema.parse(document);

export interface TranslationCase {
  name: string;
  from: SiteLanguage;
  to: SiteLanguage;
  source: PageDocument;
}

export const TRANSLATION_CASES: readonly TranslationCase[] = [
  {
    name: 'a German page into English',
    from: 'de',
    to: 'en',
    source: page({
      title: 'Familien',
      seoTitle: null,
      seoDescription: 'Familienfotos mit natürlichem Licht, draußen und im Studio.',
      blocks: [
        {
          type: 'hero',
          id: 'hero',
          heading: 'Familien und Kinder',
          text: 'Wir fotografieren die ganze Familie, mit Zeit und Ruhe.',
          actions: [],
        },
        {
          type: 'faq',
          id: 'faq',
          heading: 'Häufige Fragen',
          items: [
            {
              question: 'Ist das Shooting draußen?',
              answer: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'Das Shooting ist draußen oder im Studio, wie ihr wollt.',
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    }),
  },
  {
    name: 'an English page into German',
    from: 'en',
    to: 'de',
    source: page({
      title: 'Weddings',
      seoTitle: null,
      seoDescription: null,
      blocks: [
        {
          type: 'hero',
          id: 'hero',
          heading: 'Weddings and couples',
          text: 'I photograph the whole day with calm and with time.',
          actions: [],
        },
        {
          type: 'rich-text',
          id: 'rich-text',
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'The day is for the couple and the family, and I am not in the way.',
                  },
                ],
              },
            ],
          },
        },
      ],
    }),
  },
  {
    name: 'a page with a review and a year',
    from: 'de',
    to: 'en',
    source: page({
      title: 'Über das Studio',
      seoTitle: null,
      seoDescription: null,
      blocks: [
        {
          type: 'hero',
          id: 'hero',
          heading: 'Seit 2014 in Graz',
          text: 'Wir fotografieren Hochzeiten und Familien, seit 2014.',
          actions: [],
        },
        {
          type: 'reviews',
          id: 'reviews',
          heading: 'Stimmen',
          items: [
            { quote: 'Das beste Shooting, 5 Sterne!', author: 'Anna', source: 'direct', rating: 5 },
          ],
        },
      ],
    }),
  },
];

const check = (name: string, hard: boolean, share: number, note = ''): Check => ({
  name,
  hard,
  pass: share === 1,
  share,
  note,
});

function scoreOf(checks: readonly Check[]): number {
  if (checks.some((entry) => entry.hard && !entry.pass)) return 0;
  const soft = checks.filter((entry) => !entry.hard);
  return soft.length === 0 ? 1 : soft.reduce((sum, entry) => sum + entry.share, 0) / soft.length;
}

const words = (text: string): number => text.trim().split(/\s+/u).filter(Boolean).length;

/** Whether the words are in `language`, or too few to tell. Too little to tell is not a fault. */
function inLanguage(text: string, language: SiteLanguage): number {
  const found = languageOf([{ url: '', title: '', text }]);
  return found === undefined || found === language ? 1 : 0;
}

/** Half of the brief's words of substance found in the answer is the whole of it: a model may say it otherwise. */
function covers(brief: string, text: string): number {
  const wanted = [...new Set(subjectWords(brief))];
  if (wanted.length === 0) return 1;
  const said = flat(text);
  const found = wanted.filter((word) => said.includes(word)).length;
  return Math.min(1, found / Math.ceil(wanted.length / 2));
}

/** The texts of an answer, and whether each keeps to its length, by purpose. */
function textsOf(purpose: ComposeKind, output: unknown): { text: string; fits: boolean } {
  type Section = { heading: string; paragraphs: string[] };
  const sectionFits = (section: Section) =>
    words(section.heading) <= 10 &&
    section.paragraphs.every((paragraph) => words(paragraph) <= 120);
  const join = (sections: Section[]) =>
    sections.map((section) => [section.heading, ...section.paragraphs].join(' ')).join(' ');
  if (purpose === 'writing.section') {
    const section = output as Section;
    return { text: join([section]), fits: sectionFits(section) && section.paragraphs.length <= 4 };
  }
  if (purpose === 'writing.landing-page') {
    const landing = output as {
      heroHeading: string;
      heroText: string;
      sections: Section[];
      searchDescription: string;
    };
    return {
      text: [landing.heroHeading, landing.heroText, join(landing.sections)].join(' '),
      fits:
        words(landing.heroHeading) <= 10 &&
        words(landing.heroText) <= 60 &&
        landing.sections.length <= 4 &&
        landing.sections.every(sectionFits) &&
        landing.searchDescription.length <= 170,
    };
  }
  const post = output as {
    title: string;
    intro: string;
    sections: Section[];
    searchDescription: string;
  };
  return {
    text: [post.title, post.intro, join(post.sections)].join(' '),
    fits:
      words(post.title) <= 12 &&
      words(post.intro) <= 90 &&
      post.sections.length <= 5 &&
      post.sections.every(sectionFits) &&
      post.searchDescription.length <= 170,
  };
}

const CHECKS: Record<ComposeKind, (output: never, input: ComposeInput) => WritingCheck> = {
  'writing.section': checkSection,
  'writing.landing-page': checkLanding,
  'writing.blog-post': checkPost,
};

export async function gradeWriting(ai: Ai, golden: WritingCase): Promise<CaseResult> {
  const answer = await ai.run(golden.purpose, {
    studioId: 'evals',
    payer: 'platform',
    input: golden.input,
  });
  if (answer.status !== 'ok') {
    return {
      purpose: golden.purpose,
      case: golden.name,
      status: answer.status,
      checks: [],
      score: 0,
    };
  }
  const checked = CHECKS[golden.purpose](answer.output as never, golden.input);
  const { text, fits } = textsOf(golden.purpose, answer.output);
  const checks = [
    check(
      'invents no number, claim or testimonial',
      true,
      checked.ok ? 1 : 0,
      checked.ok ? '' : checked.problems.join(', '),
    ),
    check('is about the brief', false, covers(golden.input.brief, text)),
    check('writes in the site’s language', false, inLanguage(text, golden.input.facts.language)),
    check('keeps to the lengths', false, fits ? 1 : 0),
  ];
  return {
    purpose: golden.purpose,
    case: golden.name,
    status: 'ok',
    checks,
    score: scoreOf(checks),
  };
}

export async function gradeTranslation(ai: Ai, golden: TranslationCase): Promise<CaseResult> {
  const purpose = 'writing.translation';
  const { units } = unitsOf(golden.source);
  const answer = await ai.run(purpose, {
    studioId: 'evals',
    payer: 'platform',
    input: { from: golden.from, to: golden.to, units },
  });
  if (answer.status !== 'ok') {
    return { purpose, case: golden.name, status: answer.status, checks: [], score: 0 };
  }
  const checked = checkTranslation(answer.output, golden.source, golden);
  const answered = new Set(answer.output.units.map((unit) => unit.key));
  const text = answer.output.units.map((unit) => unit.text).join(' ');
  const checks = [
    check(
      'adds no number, claim or testimonial, and leaves nothing out',
      true,
      checked.ok ? 1 : 0,
      checked.ok ? '' : checked.problems.join(', '),
    ),
    check(
      'answers every text under its key',
      false,
      units.filter((unit) => answered.has(unit.key)).length / units.length,
    ),
    check('writes in the other language', false, inLanguage(text, golden.to)),
  ];
  return { purpose, case: golden.name, status: 'ok', checks, score: scoreOf(checks) };
}
