/**
 * A client's questionnaires in the portal (ADR 0058): the questions as they
 * were sent, and the answers, given once. The answers are read from the form
 * against that copy of the questions, so a field that is not a question, or a
 * choice the studio did not offer, is never kept.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { portalActorOf } from '../../portal/commands/sign-in.ts';
import { answersSchema, questionSchema, readAnswers } from '../domain/questions.ts';

const refSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** This client's request, by its reference: anything else is not found. */
async function clientsRequest(
  tx: Parameters<typeof queries.questionnaires.findRequestByRef>[0],
  ref: string,
  clientId: string | null,
) {
  const request = await queries.questionnaires.findRequestByRef(tx, ref);
  if (request === undefined || clientId === null || request.clientId !== clientId) {
    throw new CommandError('not_found', 'questionnaire');
  }
  return request;
}

export const questionnairePortalView = defineCommand({
  name: 'questionnaire.portal-view',
  summary: 'Read a questionnaire one was sent, in the portal, with one’s answers once given.',
  input: z.strictObject({ ref: refSchema }),
  output: z.strictObject({
    title: z.string(),
    intro: z.string(),
    questions: z.array(questionSchema),
    /** Not answered yet, and its time is not up. */
    open: z.boolean(),
    openUntil: z.iso.datetime(),
    answers: answersSchema.nullable(),
    answeredAt: z.iso.datetime().nullable(),
  }),
  permission: 'questionnaires:read',
  effect: 'read',
  exposure: { portal: true },
  async handler(ctx, { ref }) {
    const me = portalActorOf(ctx.actor);
    const request = await clientsRequest(ctx.tx, ref, me.clientId);
    ctx.entity('questionnaire-request', request.id);
    return {
      title: request.title,
      intro: request.intro,
      questions: request.questions,
      open: request.answeredAt === null && request.openUntil > ctx.now,
      openUntil: request.openUntil.toISOString(),
      answers: request.answers,
      answeredAt: request.answeredAt?.toISOString() ?? null,
    };
  },
});

export const questionnaireAnswer = defineCommand({
  name: 'questionnaire.answer',
  summary: 'Answer a questionnaire one was sent, in the portal. Answers are given once.',
  input: z.strictObject({
    ref: refSchema,
    /** The posted form, field by field: one value, or several for a group of boxes. */
    form: z.record(z.string().max(80), z.array(z.string().max(5000)).max(30)),
  }),
  output: z.strictObject({ answered: z.literal(true) }),
  permission: 'questionnaires:read',
  effect: 'write',
  exposure: { portal: true },
  // The answers are the client's words: the audit keeps that they answered, not what.
  redact: (input) => ({ ref: input.ref }),
  async handler(ctx, { ref, form }) {
    const me = portalActorOf(ctx.actor);
    const found = await clientsRequest(ctx.tx, ref, me.clientId);
    const request = await queries.questionnaires.lockRequest(ctx.tx, found.id);
    if (request === undefined) throw new CommandError('not_found', 'questionnaire');
    if (request.answeredAt !== null) throw new CommandError('conflict', 'already_answered');
    if (request.openUntil <= ctx.now) throw new CommandError('conflict', 'questionnaire_closed');
    const { answers, problems } = readAnswers(request.questions, (name) => form[name] ?? []);
    if (problems.length > 0) {
      throw new CommandError(
        'invalid_input',
        'answers',
        problems.map((problem) => ({ path: problem.key, code: problem.code })),
      );
    }
    await queries.questionnaires.keepAnswers(ctx.tx, request.id, answers, ctx.now);
    ctx.entity('questionnaire-request', request.id);
    return { answered: true as const };
  },
});
