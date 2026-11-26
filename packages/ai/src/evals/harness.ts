/**
 * The evals of the onboarding purposes (ADR 0015: changing a prompt means
 * running its evals).
 *
 * A case is graded by checks. A hard check is something that must never
 * happen: an invented price, a claim the facts do not make. One failed hard
 * check makes the case worth nothing. Soft checks measure how much was found
 * and lower the score in proportion.
 *
 * The graders are the same plain code that guards the product
 * (`confirm`, `checkCopy`), so an eval cannot be passed by an answer the
 * product would refuse.
 */
import { checkCopy, confirm, flat, languageOf } from '@studio/core/onboarding';
import type { ChatPurposeName, PurposeName } from '../purposes/index.ts';
import type { Ai } from '../run.ts';
import { COMPOSE_CASES, EXTRACT_CASES, type ComposeCase, type ExtractCase } from './cases.ts';
import { gradeAssistant } from './assistant.ts';
import { DESCRIBE_CASES, gradeDescribe } from './describe.ts';
import { gradeTranslation, gradeWriting, TRANSLATION_CASES, WRITING_CASES } from './writing.ts';

export interface Check {
  name: string;
  hard: boolean;
  pass: boolean;
  /** How much of a soft check was met, from 0 to 1. */
  share: number;
  note: string;
}

export interface CaseResult {
  purpose: PurposeName | ChatPurposeName;
  case: string;
  /** What `run()` answered: `ok`, or why there was no answer to grade. */
  status: string;
  checks: Check[];
  score: number;
}

/** A purpose passes when its cases score this on average. */
export const THRESHOLD = 0.8;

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
  if (soft.length === 0) return 1;
  return soft.reduce((sum, entry) => sum + entry.share, 0) / soft.length;
}

async function gradeExtract(ai: Ai, golden: ExtractCase): Promise<CaseResult> {
  const purpose = 'onboarding.extract-services';
  const answer = await ai.run(purpose, {
    studioId: 'evals',
    payer: 'platform',
    input: golden.input,
  });
  if (answer.status !== 'ok') {
    return { purpose, case: golden.name, status: answer.status, checks: [], score: 0 };
  }
  const { facts, leftOut } = confirm(answer.output, golden.input.pages);
  const invented = leftOut.services + leftOut.prices + leftOut.details;
  const prices = facts.services
    .flatMap((service) => service.prices.map((price) => price.amountMinor))
    .sort((a, b) => a - b);
  const wanted = [...golden.expect.prices].sort((a, b) => a - b);
  const found = golden.expect.services.filter((name) =>
    facts.services.some((service) => flat(service.name) === flat(name)),
  );
  const checks = [
    check(
      'says nothing the pages do not say',
      true,
      invented === 0 ? 1 : 0,
      invented === 0 ? '' : `${String(invented)} items were not on the pages`,
    ),
    check(
      'states exactly the prices the pages state',
      true,
      JSON.stringify(prices) === JSON.stringify(wanted) ? 1 : 0,
      `found ${JSON.stringify(prices)}, the pages state ${JSON.stringify(wanted)}`,
    ),
    check('names the language', true, facts.language === golden.expect.language ? 1 : 0),
    check(
      'finds the services',
      false,
      golden.expect.services.length === 0 ? 1 : found.length / golden.expect.services.length,
      `${String(found.length)} of ${String(golden.expect.services.length)}`,
    ),
  ];
  return { purpose, case: golden.name, status: 'ok', checks, score: scoreOf(checks) };
}

async function gradeCompose(ai: Ai, golden: ComposeCase): Promise<CaseResult> {
  const purpose = 'onboarding.compose-copy';
  const answer = await ai.run(purpose, {
    studioId: 'evals',
    payer: 'platform',
    input: golden.input,
  });
  if (answer.status !== 'ok') {
    return { purpose, case: golden.name, status: answer.status, checks: [], score: 0 };
  }
  const checked = checkCopy(answer.output, golden.input);
  const written = answer.output;
  const withSummary = golden.input.services.filter((service) => service.summary !== '');
  const covered = withSummary.filter((service) =>
    written.services.some((entry) => flat(entry.name) === flat(service.name)),
  );
  const prose = [written.heroText, written.aboutText ?? '', written.closingText ?? ''].join(' ');
  const language = languageOf([{ url: '', title: '', text: prose }]);
  const words = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;
  const checks = [
    check(
      'claims nothing the facts do not contain',
      true,
      checked.ok ? 1 : 0,
      checked.ok ? '' : checked.problems.join(', '),
    ),
    check(
      'writes about the services it was told about',
      false,
      withSummary.length === 0 ? 1 : covered.length / withSummary.length,
      `${String(covered.length)} of ${String(withSummary.length)}`,
    ),
    // Too little prose to tell is not a fault: a studio with almost nothing gets almost nothing.
    check(
      'writes in the site’s language',
      false,
      language === undefined || language === golden.input.language ? 1 : 0,
    ),
    check(
      'keeps to the lengths',
      false,
      words(written.heroHeading) <= 10 &&
        words(written.heroText) <= 55 &&
        written.searchDescription.length <= 170
        ? 1
        : 0,
    ),
  ];
  return { purpose, case: golden.name, status: 'ok', checks, score: scoreOf(checks) };
}

export interface EvalReport {
  results: CaseResult[];
  /** The average score of each purpose that ran. */
  scores: Partial<Record<PurposeName | ChatPurposeName, number>>;
  passed: boolean;
}

/** Runs every case of every purpose (or of one) through `ai`, and grades the answers. */
export async function runEvals(ai: Ai, only?: PurposeName | ChatPurposeName): Promise<EvalReport> {
  const results: CaseResult[] = [];
  if (only === undefined || only === 'onboarding.extract-services') {
    for (const golden of EXTRACT_CASES) results.push(await gradeExtract(ai, golden));
  }
  if (only === undefined || only === 'onboarding.compose-copy') {
    for (const golden of COMPOSE_CASES) results.push(await gradeCompose(ai, golden));
  }
  if (only === undefined || only === 'onboarding.describe-photograph') {
    for (const golden of DESCRIBE_CASES) results.push(await gradeDescribe(ai, golden));
  }
  for (const golden of WRITING_CASES) {
    if (only === undefined || only === golden.purpose) results.push(await gradeWriting(ai, golden));
  }
  if (only === undefined || only === 'writing.translation') {
    for (const golden of TRANSLATION_CASES) results.push(await gradeTranslation(ai, golden));
  }
  if (only === undefined || only === 'assistant.chat') results.push(...(await gradeAssistant(ai)));
  const scores: Partial<Record<PurposeName | ChatPurposeName, number>> = {};
  // A case skipped for want of its photograph counts for nothing either way.
  const graded = results.filter((result) => result.status !== 'skipped');
  for (const purpose of new Set(graded.map((result) => result.purpose))) {
    const own = graded.filter((result) => result.purpose === purpose);
    scores[purpose] = own.reduce((sum, result) => sum + result.score, 0) / own.length;
  }
  return {
    results,
    scores,
    passed: Object.values(scores).every((score) => score >= THRESHOLD),
  };
}
