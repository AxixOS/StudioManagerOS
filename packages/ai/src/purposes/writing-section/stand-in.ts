/**
 * What the stand-in answers for `writing.section`. See `../writing-stand-in.ts`.
 */
import type { ComposeInput, SectionOutput } from '@studio/core/writing';
import { sectionFrom } from '../writing-stand-in.ts';

export const writeSectionByRules = (input: ComposeInput): SectionOutput =>
  sectionFrom(input, input.brief);
