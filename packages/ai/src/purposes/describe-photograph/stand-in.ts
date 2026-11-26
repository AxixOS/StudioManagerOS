/**
 * What the stand-in answers for `onboarding.describe-photograph`.
 *
 * It cannot see. It answers with a fixed line in the requested language, so
 * that tests and this machine run the real path, with the real guard and the
 * real place a suggestion is kept, for nothing. The line says plainly that it
 * is a stand-in's, so nobody can take it for a description of the photograph.
 */
import type { DescribeInput, DescribeOutput } from '@studio/core/onboarding';

export const STAND_IN_DESCRIPTION = {
  de: 'Platzhalter-Beschreibung der Testumgebung, bitte durch eine eigene ersetzen',
  en: 'Stand-in description from the test setup, please replace it with your own',
} as const;

export function describeByRule(input: DescribeInput): DescribeOutput {
  return { description: STAND_IN_DESCRIPTION[input.locale] };
}
