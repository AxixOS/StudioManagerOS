/**
 * What the stand-in answers for `writing.landing-page`. See `../writing-stand-in.ts`.
 */
import type { ComposeInput, LandingOutput } from '@studio/core/writing';
import {
  closest,
  headingOf,
  searchLine,
  sectionFrom,
  serviceSections,
} from '../writing-stand-in.ts';

export function writeLandingByRules(input: ComposeInput): LandingOutput {
  const services = serviceSections(input, 3);
  const about = sectionFrom(input, input.brief);
  const sections = services.length >= 2 ? services : [about, ...services].slice(0, 2);
  return {
    heroHeading: headingOf(input.brief) || input.pageTitle,
    heroText: closest(input, input.brief, 1).join(' '),
    sections,
    searchDescription: searchLine(input),
  };
}
