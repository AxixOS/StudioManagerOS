/**
 * What the stand-in answers for `writing.blog-post`. See `../writing-stand-in.ts`.
 */
import type { ComposeInput, PostOutput } from '@studio/core/writing';
import {
  closest,
  headingOf,
  searchLine,
  sectionFrom,
  serviceSections,
} from '../writing-stand-in.ts';

export function writePostByRules(input: ComposeInput): PostOutput {
  const [intro = '', ...rest] = closest(input, input.brief, 4);
  // The opening takes the closest sentence; the first section the next ones, never the same again.
  const main = {
    ...sectionFrom(input, input.brief),
    paragraphs: rest.length === 0 ? [] : [rest.join(' ')],
  };
  return {
    title: headingOf(input.brief) || input.pageTitle,
    searchDescription: searchLine(input),
    intro,
    sections: [main, ...serviceSections(input, 2)].filter(
      (section) => section.paragraphs.length > 0,
    ),
  };
}
