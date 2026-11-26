/**
 * A model's answer, held to the guard and turned into blocks (ADR 0061).
 *
 * What passes becomes the blocks of the vocabulary, cut to what a block can
 * hold; what fails is kept as failed, with its codes, and nothing of it can be
 * applied. An answer is never repaired: a number is not taken out of a
 * sentence to make it pass.
 */
import type { DraftValue } from '../../site/domain/draft.ts';
import { inventions } from './guard.ts';
import type {
  ComposeInput,
  LandingOutput,
  PostOutput,
  SectionOutput,
  Written,
  WrittenBlock,
  WrittenSection,
} from './schemas.ts';

export type WritingCheck = { ok: true; written: Written } | { ok: false; problems: string[] };

/** Text on one line, cut to `max` characters with an ellipsis. */
export const clip = (text: string, max: number): string => {
  const tidy = text.replace(/\s+/g, ' ').trim();
  return tidy.length <= max ? tidy : `${tidy.slice(0, max - 1).trimEnd()}…`;
};

/** What a block of the vocabulary can hold. */
const LIMITS = {
  heading: 120,
  sentence: 400,
  paragraph: 2000,
  title: 120,
  searchDescription: 200,
  paragraphs: 4,
} as const;

const textNode = (text: string): DraftValue => ({ type: 'text', text });

/** One section as a block of formatted text: its heading, then its paragraphs. */
export function sectionBlock(section: WrittenSection): WrittenBlock {
  const paragraphs = section.paragraphs
    .map((paragraph) => clip(paragraph, LIMITS.paragraph))
    .filter((paragraph) => paragraph !== '')
    .slice(0, LIMITS.paragraphs);
  const heading = clip(section.heading, LIMITS.heading);
  return {
    type: 'rich-text',
    body: {
      type: 'doc',
      content: [
        ...(heading === ''
          ? []
          : [{ type: 'heading', attrs: { level: 2 }, content: [textNode(heading)] }]),
        ...paragraphs.map((paragraph) => ({ type: 'paragraph', content: [textNode(paragraph)] })),
      ],
    },
  };
}

const sectionTexts = (section: WrittenSection): string[] => [
  section.heading,
  ...section.paragraphs,
];

const filled = (section: WrittenSection): boolean =>
  section.heading.trim() !== '' && section.paragraphs.some((paragraph) => paragraph.trim() !== '');

/** Everything the draft may build on: the studio's own words and the person's brief. */
function knownOf(input: ComposeInput): { known: string[]; voiceFrom: string[] } {
  const { facts } = input;
  const own = [...facts.about, ...facts.services.map((service) => service.summary)];
  return {
    known: [
      facts.studioName,
      facts.place ?? '',
      ...own,
      ...facts.services.map((service) => service.name),
      input.brief,
      input.pageTitle,
    ],
    voiceFrom: own,
  };
}

function guarded(texts: string[], input: ComposeInput, more: string[] = []): string[] {
  const { known, voiceFrom } = knownOf(input);
  const problems = new Set([
    ...inventions({ texts, known, language: input.facts.language, voiceFrom }),
    ...more,
  ]);
  return [...problems].sort();
}

export function checkSection(output: SectionOutput, input: ComposeInput): WritingCheck {
  const problems = guarded(sectionTexts(output), input, filled(output) ? [] : ['empty']);
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, written: { blocks: [sectionBlock(output)], fields: {} } };
}

/** The most sections a landing page and a post are given. More are left out. */
const SECTIONS = { landing: 4, post: 5 } as const;

export function checkLanding(output: LandingOutput, input: ComposeInput): WritingCheck {
  const sections = output.sections.filter(filled).slice(0, SECTIONS.landing);
  const empty = output.heroHeading.trim() === '' || sections.length === 0;
  const problems = guarded(
    [
      output.heroHeading,
      output.heroText,
      output.searchDescription,
      ...sections.flatMap(sectionTexts),
    ],
    input,
    empty ? ['empty'] : [],
  );
  if (problems.length > 0) return { ok: false, problems };
  const heroText = clip(output.heroText, LIMITS.sentence);
  const searchDescription = clip(output.searchDescription, LIMITS.searchDescription);
  return {
    ok: true,
    written: {
      blocks: [
        {
          type: 'hero',
          heading: clip(output.heroHeading, LIMITS.heading),
          ...(heroText === '' ? {} : { text: heroText }),
          actions: [],
        },
        ...sections.map((section) => sectionBlock(section)),
      ],
      fields: searchDescription === '' ? {} : { seoDescription: searchDescription },
    },
  };
}

export function checkPost(output: PostOutput, input: ComposeInput): WritingCheck {
  const sections = output.sections.filter(filled).slice(0, SECTIONS.post);
  const intro = clip(output.intro, LIMITS.paragraph);
  const empty = output.title.trim() === '' || (sections.length === 0 && intro === '');
  const problems = guarded(
    [output.title, output.searchDescription, output.intro, ...sections.flatMap(sectionTexts)],
    input,
    empty ? ['empty'] : [],
  );
  if (problems.length > 0) return { ok: false, problems };
  const [first, ...rest] = sections;
  // The opening paragraph stands before the first heading, in the first block.
  const blocks: WrittenBlock[] =
    first === undefined
      ? [sectionBlock({ heading: '', paragraphs: [intro] })]
      : [
          intro === ''
            ? sectionBlock(first)
            : {
                type: 'rich-text',
                body: {
                  type: 'doc',
                  content: [
                    { type: 'paragraph', content: [textNode(intro)] },
                    ...(sectionBlock(first).body as { content: DraftValue[] }).content,
                  ],
                },
              },
          ...rest.map((section) => sectionBlock(section)),
        ];
  const searchDescription = clip(output.searchDescription, LIMITS.searchDescription);
  return {
    ok: true,
    written: {
      blocks,
      fields: {
        title: clip(output.title, LIMITS.title),
        ...(searchDescription === '' ? {} : { seoDescription: searchDescription }),
      },
    },
  };
}
