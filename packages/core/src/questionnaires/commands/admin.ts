/**
 * A studio's questionnaires (ADR 0058): the list, one with what was sent of
 * it, writing one, archiving it, and reading a client's answers. A question
 * keeps the key it was made with, so an edit never moves an answer.
 */
import { randomBytes } from 'node:crypto';
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import {
  answersSchema,
  MAX_QUESTIONS,
  questionKey,
  questionSchema,
  questionsSchema,
  type Question,
} from '../domain/questions.ts';

const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A new question's key: eight letters and digits, made once. */
export function newQuestionKey(): string {
  return Array.from(randomBytes(8), (byte) => KEY_ALPHABET[byte % KEY_ALPHABET.length]).join('');
}

const requestSchema = z.strictObject({
  id: z.uuid(),
  client: z.strictObject({ id: z.uuid(), name: z.string() }),
  title: z.string(),
  sentAt: z.iso.datetime(),
  openUntil: z.iso.datetime(),
  remindedAt: z.iso.datetime().nullable(),
  answeredAt: z.iso.datetime().nullable(),
});

const asRequest = (row: queries.questionnaires.RequestRow): z.input<typeof requestSchema> => ({
  id: row.id,
  client: { id: row.clientId, name: row.clientName },
  title: row.title,
  sentAt: row.sentAt.toISOString(),
  openUntil: row.openUntil.toISOString(),
  remindedAt: row.remindedAt?.toISOString() ?? null,
  answeredAt: row.answeredAt?.toISOString() ?? null,
});

export const questionnaireList = defineCommand({
  name: 'questionnaire.list',
  summary: "List the studio's questionnaires, and the ones sent to one client.",
  input: z.strictObject({ archived: z.boolean().default(false), clientId: z.uuid().optional() }),
  output: z.strictObject({
    questionnaires: z.array(
      z.strictObject({
        id: z.uuid(),
        title: z.string(),
        questions: z.int(),
        archived: z.boolean(),
        updatedAt: z.iso.datetime(),
      }),
    ),
    sent: z.array(requestSchema),
  }),
  permission: 'questionnaires:read',
  effect: 'read',
  async handler(ctx, { archived, clientId }) {
    const rows = await queries.questionnaires.listQuestionnaires(ctx.tx, { archived });
    const sent =
      clientId === undefined ? [] : await queries.questionnaires.listRequests(ctx.tx, { clientId });
    return {
      questionnaires: rows.map((row) => ({
        id: row.id,
        title: row.title,
        questions: row.questions.length,
        archived: row.archivedAt !== null,
        updatedAt: row.updatedAt.toISOString(),
      })),
      sent: sent.map(asRequest),
    };
  },
});

export const questionnaireView = defineCommand({
  name: 'questionnaire.view',
  summary: 'Read one questionnaire: its questions, and to whom it was sent and who answered.',
  input: z.strictObject({ id: z.uuid() }),
  output: z.strictObject({
    id: z.uuid(),
    title: z.string(),
    intro: z.string(),
    questions: z.array(questionSchema),
    archived: z.boolean(),
    sent: z.array(requestSchema),
  }),
  permission: 'questionnaires:read',
  effect: 'read',
  async handler(ctx, { id }) {
    const row = await queries.questionnaires.findQuestionnaire(ctx.tx, id);
    if (row === undefined) throw new CommandError('not_found', 'questionnaire');
    const sent = await queries.questionnaires.listRequests(ctx.tx, { questionnaireId: id });
    ctx.entity('questionnaire', id);
    return {
      id: row.id,
      title: row.title,
      intro: row.intro,
      questions: row.questions,
      archived: row.archivedAt !== null,
      sent: sent.map(asRequest),
    };
  },
});

/** A question as the editor sends it: a new one has no key yet. */
const editedQuestion = questionSchema.extend({ key: questionKey.optional() });

export const questionnaireSave = defineCommand({
  name: 'questionnaire.save',
  summary: 'Write a questionnaire: a new one, or a change to one the studio has.',
  input: z.strictObject({
    id: z.uuid().optional(),
    title: z.string().trim().min(1).max(160),
    intro: z.string().trim().max(2000).default(''),
    questions: z.array(editedQuestion).max(MAX_QUESTIONS),
  }),
  output: z.strictObject({ id: z.uuid(), keys: z.array(questionKey) }),
  permission: 'questionnaires:edit',
  effect: 'write',
  async handler(ctx, { id, title, intro, questions }) {
    const existing =
      id === undefined ? undefined : await queries.questionnaires.findQuestionnaire(ctx.tx, id);
    if (id !== undefined && existing === undefined) {
      throw new CommandError('not_found', 'questionnaire');
    }
    const known = new Set(existing?.questions.map((question) => question.key) ?? []);
    const keyed: Question[] = questions.map((question) => {
      // A key comes from the questionnaire itself, never from the editor's choosing.
      if (question.key !== undefined && !known.has(question.key)) {
        throw new CommandError('invalid_input', 'question_key_unknown', [
          { path: 'questions', code: 'question_key_unknown' },
        ]);
      }
      return { ...question, key: question.key ?? newQuestionKey() };
    });
    const parsed = questionsSchema.safeParse(keyed);
    if (!parsed.success) {
      throw new CommandError(
        'invalid_input',
        'questions',
        parsed.error.issues.map((issue) => ({
          path: ['questions', ...issue.path.map(String)].join('.'),
          code: issue.message,
        })),
      );
    }
    if (existing === undefined) {
      const row = await queries.questionnaires.insertQuestionnaire(ctx.tx, {
        studioId: ctx.studioId,
        title,
        intro,
        questions: parsed.data,
      });
      ctx.entity('questionnaire', row.id);
      return { id: row.id, keys: parsed.data.map((question) => question.key) };
    }
    await queries.questionnaires.updateQuestionnaire(
      ctx.tx,
      existing.id,
      { title, intro, questions: parsed.data },
      ctx.now,
    );
    ctx.entity('questionnaire', existing.id);
    return { id: existing.id, keys: parsed.data.map((question) => question.key) };
  },
});

export const questionnaireArchive = defineCommand({
  name: 'questionnaire.archive',
  summary: 'Archive a questionnaire, or bring it back. What was sent of it stays.',
  input: z.strictObject({ id: z.uuid(), archived: z.boolean() }),
  output: z.strictObject({ archived: z.boolean() }),
  permission: 'questionnaires:edit',
  effect: 'write',
  async handler(ctx, { id, archived }) {
    const existing = await queries.questionnaires.findQuestionnaire(ctx.tx, id);
    if (existing === undefined) throw new CommandError('not_found', 'questionnaire');
    await queries.questionnaires.updateQuestionnaire(
      ctx.tx,
      id,
      { archivedAt: archived ? (existing.archivedAt ?? ctx.now) : null },
      ctx.now,
    );
    ctx.entity('questionnaire', id);
    return { archived };
  },
});

export const questionnaireAnswers = defineCommand({
  name: 'questionnaire.answers',
  summary: 'Read what one client was asked and what they answered, against the questions as sent.',
  input: z.strictObject({ requestId: z.uuid() }),
  output: z.strictObject({
    id: z.uuid(),
    questionnaireId: z.uuid(),
    title: z.string(),
    clientId: z.uuid(),
    questions: z.array(questionSchema),
    answers: answersSchema.nullable(),
    sentAt: z.iso.datetime(),
    openUntil: z.iso.datetime(),
    answeredAt: z.iso.datetime().nullable(),
  }),
  permission: 'questionnaires:read',
  effect: 'read',
  async handler(ctx, { requestId }) {
    const row = await queries.questionnaires.findRequest(ctx.tx, requestId);
    if (row === undefined) throw new CommandError('not_found', 'request');
    ctx.entity('questionnaire-request', row.id);
    return {
      id: row.id,
      questionnaireId: row.questionnaireId,
      title: row.title,
      clientId: row.clientId,
      questions: row.questions,
      answers: row.answers,
      sentAt: row.sentAt.toISOString(),
      openUntil: row.openUntil.toISOString(),
      answeredAt: row.answeredAt?.toISOString() ?? null,
    };
  },
});
