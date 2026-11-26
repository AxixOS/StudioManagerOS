import { extractionInputSchema, extractionSchema } from '@studio/core/onboarding';
import { definePurpose } from '../purpose.ts';
import { INSTRUCTIONS } from './prompt.v2.ts';
import { readByRules } from './stand-in.ts';

/** Text from a website must not be able to close the tag it is shown in. */
const inTag = (text: string): string => text.replaceAll('<', '‹').replaceAll('>', '›');

/**
 * Reads the pages of a studio's own website and reports what they say: its
 * services, the prices it states, its name and how to reach it. Platform-paid:
 * it is part of showing a studio its preview.
 */
export const extractServices = definePurpose({
  name: 'onboarding.extract-services',
  payers: ['platform'],
  personalData: false,
  model: 'claude-opus-5-5',
  // Careful copying, not invention: the default depth is enough, and the answer is checked afterwards.
  effort: 'medium',
  maxOutputTokens: 8000,
  promptVersion: 2,
  usesBrief: true,
  instructions: INSTRUCTIONS,
  input: extractionInputSchema,
  output: extractionSchema,
  message: ({ pages }) =>
    pages
      .map(
        (page) =>
          `<page url="${inTag(page.url).replaceAll('"', '')}" title="${inTag(page.title).replaceAll('"', '')}">\n${inTag(page.text)}\n</page>`,
      )
      .join('\n\n'),
  standIn: readByRules,
});
