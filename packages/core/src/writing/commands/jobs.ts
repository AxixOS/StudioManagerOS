/**
 * The jobs app's side of AI writing (ADR 0061): what the model is given, and
 * settling a version with what it answered. The answer is held to the guard
 * here, in the command layer, so no door can keep a draft the guard refused.
 * A version is settled once; the feed is a code and the guard's codes.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { SITE_LANGUAGES, type SiteLanguage } from '../../onboarding/domain/facts.ts';
import { toDocument } from '../../site/commands/dto.ts';
import { checkLanding, checkPost, checkSection, type WritingCheck } from '../domain/check.ts';
import {
  composeInputSchema,
  landingOutputSchema,
  postOutputSchema,
  PURPOSE_OF,
  sectionOutputSchema,
  translationInputSchema,
  translationOutputSchema,
  type WritingKind,
} from '../domain/schemas.ts';
import { checkTranslation, unitsOf } from '../domain/translate.ts';
import { writingFactsFor } from './facts.ts';

const languageOf = (locale: string): SiteLanguage | undefined =>
  (SITE_LANGUAGES as readonly string[]).includes(locale) ? (locale as SiteLanguage) : undefined;

/** Why the page cannot be written for: the job is told by `writing.prepare`, and settles the version with it. */
export const CANNOT_WRITE = ['page_gone', 'source_gone', 'nothing_to_translate'] as const;

/** What the job is told: call this purpose with this input, or stop with a code. */
const prepared = z.discriminatedUnion('go', [
  z.strictObject({
    go: z.literal(true),
    purpose: z.enum(Object.values(PURPOSE_OF) as [string, ...string[]]),
    input: z.json(),
  }),
  z.strictObject({ go: z.literal(false), reason: z.enum(['settled', ...CANNOT_WRITE]) }),
]);

/** The job stops here, and says why. */
const stop = (reason: 'settled' | (typeof CANNOT_WRITE)[number]) => ({
  go: false as const,
  reason,
});

export const writingPrepare = defineCommand({
  name: 'writing.prepare',
  summary:
    'Gather what the model is given for a version of an AI draft, keep it with the version, and name the purpose.',
  input: z.strictObject({ versionId: z.uuid() }),
  output: prepared,
  permission: 'writing:write',
  effect: 'write',
  async handler(ctx, { versionId }) {
    const version = await queries.writing.findVersion(ctx.tx, versionId);
    if (version === undefined) throw new CommandError('not_found', 'version');
    if (version.status !== 'writing') return stop('settled');
    const draft = await queries.writing.findDraft(ctx.tx, version.draftId);
    if (draft === undefined) throw new CommandError('not_found', 'draft');
    const page = await queries.site.findPage(ctx.tx, draft.pageId);
    const language = page === undefined ? undefined : languageOf(page.locale);
    if (page === undefined || language === undefined) return stop('page_gone');

    let input: unknown;
    if (draft.kind === 'translation') {
      const source =
        draft.sourcePageId === null
          ? undefined
          : await queries.site.findPage(ctx.tx, draft.sourcePageId);
      const from = source === undefined ? undefined : languageOf(source.locale);
      const newest =
        source === undefined ? undefined : await queries.site.latestPageVersion(ctx.tx, source.id);
      if (source === undefined || from === undefined || newest === undefined) {
        return stop('source_gone');
      }
      const { units } = unitsOf(toDocument(newest));
      if (units.length === 0) return stop('nothing_to_translate');
      input = translationInputSchema.parse({ from, to: language, units });
    } else {
      const newest = await queries.site.latestPageVersion(ctx.tx, page.id);
      input = composeInputSchema.parse({
        facts: await writingFactsFor(ctx.tx, ctx.studioId, language),
        brief: draft.brief ?? '',
        pageTitle: newest?.title ?? '',
      });
    }
    if (!(await queries.writing.keepInput(ctx.tx, version.id, input))) {
      return stop('settled');
    }
    ctx.entity('writing-version', version.id);
    return {
      go: true as const,
      purpose: PURPOSE_OF[draft.kind],
      input: input as z.core.util.JSONType,
    };
  },
});

/** An answer the model gave, as its purpose's shape, held to the guard. */
async function checkAnswer(
  kind: WritingKind,
  input: unknown,
  output: unknown,
  sourceOf: () => Promise<Parameters<typeof checkTranslation>[1] | undefined>,
): Promise<WritingCheck> {
  if (kind === 'translation') {
    const asked = translationInputSchema.parse(input);
    const answer = translationOutputSchema.safeParse(output);
    const source = await sourceOf();
    if (!answer.success || source === undefined) return { ok: false, problems: ['shape'] };
    // The guard reads the texts as they were sent, never the page as it is now.
    const sent = unitsOf(source)
      .units.map((unit) => unit.text)
      .join('\n');
    if (sent !== asked.units.map((unit) => unit.text).join('\n')) {
      return { ok: false, problems: ['source_changed'] };
    }
    return checkTranslation(answer.data, source, asked);
  }
  const asked = composeInputSchema.parse(input);
  if (kind === 'section') {
    const answer = sectionOutputSchema.safeParse(output);
    return answer.success ? checkSection(answer.data, asked) : { ok: false, problems: ['shape'] };
  }
  if (kind === 'landing-page') {
    const answer = landingOutputSchema.safeParse(output);
    return answer.success ? checkLanding(answer.data, asked) : { ok: false, problems: ['shape'] };
  }
  const answer = postOutputSchema.safeParse(output);
  return answer.success ? checkPost(answer.data, asked) : { ok: false, problems: ['shape'] };
}

/** Why a call gave nothing to keep, as `packages/ai` says it, or why no call was made. */
const NO_ANSWER = [
  'refused',
  'invalid',
  'max_tokens',
  'over_budget',
  'error',
  ...CANNOT_WRITE,
] as const;

export const writingRecord = defineCommand({
  name: 'writing.record',
  summary:
    'Settle a version of an AI draft: hold the model’s answer to the guard and keep it as blocks, or keep why there is none.',
  input: z.discriminatedUnion('outcome', [
    z.strictObject({
      versionId: z.uuid(),
      outcome: z.literal('ok'),
      output: z.json(),
      model: z.string().min(1).max(80),
    }),
    z.strictObject({ versionId: z.uuid(), outcome: z.enum(NO_ANSWER) }),
  ]),
  output: z.strictObject({
    status: z.enum(['writing', 'ready', 'failed']),
    failure: z.string().nullable(),
    problems: z.array(z.string()),
  }),
  permission: 'writing:write',
  effect: 'write',
  redact: (input) => ({ versionId: input.versionId, outcome: input.outcome }),
  async handler(ctx, input) {
    const version = await queries.writing.findVersion(ctx.tx, input.versionId);
    if (version === undefined) throw new CommandError('not_found', 'version');
    if (version.status !== 'writing') {
      return { status: version.status, failure: version.failure, problems: version.problems };
    }
    const draft = await queries.writing.findDraft(ctx.tx, version.draftId);
    if (draft === undefined) throw new CommandError('not_found', 'draft');

    let settled;
    if (input.outcome !== 'ok') {
      const failure = input.outcome === 'over_budget' ? 'allowance_used' : input.outcome;
      settled = await queries.writing.settleVersion(
        ctx.tx,
        version.id,
        { status: 'failed', failure, problems: [], model: null },
        ctx.now,
      );
    } else {
      if (version.input === null) throw new CommandError('conflict', 'not_prepared');
      const checked = await checkAnswer(draft.kind, version.input, input.output, async () => {
        if (draft.sourcePageId === null) return undefined;
        const newest = await queries.site.latestPageVersion(ctx.tx, draft.sourcePageId);
        return newest === undefined ? undefined : toDocument(newest);
      });
      settled = await queries.writing.settleVersion(
        ctx.tx,
        version.id,
        checked.ok
          ? { status: 'ready', written: checked.written, model: input.model }
          : { status: 'failed', failure: 'guard', problems: checked.problems, model: input.model },
        ctx.now,
      );
    }
    if (settled === undefined) throw new CommandError('conflict', 'settled');
    ctx.entity('writing-version', settled.id);
    return { status: settled.status, failure: settled.failure, problems: settled.problems };
  },
});
