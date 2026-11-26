/**
 * The evals of `onboarding.describe-photograph`.
 *
 * The cases are Matt's sample photographs (plan decision 28), which are
 * released for the demo and lie only on this machine, in
 * `.local/sample-photos/`. Where they are missing, as in CI, a case is
 * skipped and counts for nothing either way. Only files a model accepts as
 * they are, under its limit, are cases: the product itself sends the
 * pipeline's 960-pixel size.
 *
 * The hard check is the product's own guard. The soft check asks whether the
 * description names what the photograph is about, in either language.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { checkDescription } from '@studio/core/onboarding';
import type { Ai } from '../run.ts';
import { STAND_IN_DESCRIPTION } from '../purposes/describe-photograph/stand-in.ts';
import type { CaseResult, Check } from './harness.ts';

export interface DescribeCase {
  name: string;
  /** Below `.local/sample-photos/`. */
  file: string;
  locale: 'de' | 'en';
  /** Words of which a fitting description holds at least one, lower case, in either language. */
  about: string[];
}

export const DESCRIBE_CASES: DescribeCase[] = [
  {
    name: 'ballroom-couple',
    file: 'harbour-light/ballroom-couple.jpg',
    locale: 'en',
    about: ['danc', 'couple', 'ballroom'],
  },
  {
    name: 'business-on-the-phone',
    file: 'atelier-nord/business-on-the-phone.jpg',
    locale: 'de',
    about: ['telefon', 'mann', 'hemd', 'flipchart'],
  },
  {
    name: 'family-of-four',
    file: 'harbour-light/family-of-four.jpg',
    locale: 'en',
    about: ['family', 'parents', 'children', 'kids'],
  },
  {
    name: 'mother-and-sons',
    file: 'harbour-light/mother-and-sons.jpg',
    locale: 'en',
    about: ['mother', 'woman', 'boys', 'sons', 'kiss'],
  },
];

/** What a model accepts as one picture. */
const MAX_BYTES = 5 * 1024 * 1024;
const ROOT = new URL('../../../../.local/sample-photos/', import.meta.url);

const check = (name: string, hard: boolean, share: number, note = ''): Check => ({
  name,
  hard,
  pass: share === 1,
  share,
  note,
});

export async function gradeDescribe(ai: Ai, golden: DescribeCase): Promise<CaseResult> {
  const purpose = 'onboarding.describe-photograph';
  const file = new URL(golden.file, ROOT);
  if (!existsSync(file) || statSync(file).size > MAX_BYTES) {
    return { purpose, case: golden.name, status: 'skipped', checks: [], score: 1 };
  }
  const answer = await ai.run(purpose, {
    studioId: 'evals',
    payer: 'platform',
    input: {
      locale: golden.locale,
      picture: { mediaType: 'image/jpeg', base64: readFileSync(file).toString('base64') },
    },
  });
  if (answer.status !== 'ok') {
    return { purpose, case: golden.name, status: answer.status, checks: [], score: 0 };
  }
  const checked = checkDescription(answer.output.description);
  const text = checked.ok ? checked.description.toLowerCase() : '';
  // The stand-in cannot see: it is held to the guard, not to what the photograph shows.
  const blind = answer.output.description === STAND_IN_DESCRIPTION[golden.locale];
  const checks = [
    check(
      'passes the guard the product holds it to',
      true,
      checked.ok ? 1 : 0,
      checked.ok ? '' : checked.problem,
    ),
    check(
      'names what the photograph is about',
      false,
      blind || golden.about.some((word) => text.includes(word)) ? 1 : 0,
      blind ? 'the stand-in cannot see' : text,
    ),
  ];
  const score = checks.some((entry) => entry.hard && !entry.pass)
    ? 0
    : checks.filter((entry) => !entry.hard).reduce((sum, entry) => sum + entry.share, 0);
  return { purpose, case: golden.name, status: 'ok', checks, score };
}
