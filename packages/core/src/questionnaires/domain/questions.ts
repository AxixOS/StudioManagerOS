/**
 * A questionnaire's questions and a client's answers (ADR 0058): one model,
 * where the old system had four stacks and one kind of question (inventory §7.3).
 *
 * Each question has a key that is made once and never changes, so editing a
 * questionnaire cannot move an answer under another question, which is what
 * renumbering did in the old system. A questionnaire
 * sent to a client keeps a copy of its questions as they were, and the answers
 * are kept against that copy.
 *
 * Every kind of question is an ordinary form field, so the portal's page needs
 * no script. Pure code.
 */
import { z } from 'zod';

export const QUESTION_KINDS = ['short', 'long', 'choice', 'choices', 'date', 'yes-no'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const MAX_QUESTIONS = 60;
export const MAX_OPTIONS = 20;
const MAX_SHORT = 300;
const MAX_LONG = 5000;

/** A question's key: eight letters and digits, made once by the command that adds it. */
export const questionKey = z.string().regex(/^[a-z0-9]{8}$/);

export const questionSchema = z.object({
  key: questionKey,
  kind: z.enum(QUESTION_KINDS),
  label: z.string().trim().min(1).max(300),
  help: z.string().trim().max(600).default(''),
  required: z.boolean().default(false),
  /** The choices of a `choice` or `choices` question, as the studio wrote them; none for the others. */
  options: z.array(z.string().trim().min(1).max(200)).max(MAX_OPTIONS).default([]),
});
export type Question = z.infer<typeof questionSchema>;

export const questionsSchema = z
  .array(questionSchema)
  .max(MAX_QUESTIONS)
  .superRefine((questions, ctx) => {
    const keys = new Set<string>();
    questions.forEach((question, index) => {
      if (keys.has(question.key)) {
        ctx.addIssue({ code: 'custom', path: [index, 'key'], message: 'question_key_twice' });
      }
      keys.add(question.key);
      const hasChoices = question.kind === 'choice' || question.kind === 'choices';
      if (hasChoices && question.options.length < 2) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'options'],
          message: 'question_needs_options',
        });
      }
      if (!hasChoices && question.options.length > 0) {
        ctx.addIssue({ code: 'custom', path: [index, 'options'], message: 'question_has_options' });
      }
      if (new Set(question.options).size !== question.options.length) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'options'],
          message: 'question_option_twice',
        });
      }
    });
  });

/** An answer as kept: text, the chosen options, a day, or yes and no. */
export type Answer = string | string[] | boolean;
export type Answers = Record<string, Answer>;

/** Why the answers cannot be taken: a code and the question it is about. */
export type AnswerProblem = { key: string; code: 'answer_required' | 'answer_invalid' };

/** A form field's values for one question: none, one, or several (a group of boxes). */
export type FormValues = (key: string) => string[];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The answers in a posted form, read against the questions as they were sent:
 * a field that is not a question is ignored, a choice that is not one of the
 * question's options is a problem, and an empty answer is no answer.
 */
export function readAnswers(
  questions: readonly Question[],
  form: FormValues,
): { answers: Answers; problems: AnswerProblem[] } {
  const answers: Answers = {};
  const problems: AnswerProblem[] = [];
  for (const question of questions) {
    const given = form(`q-${question.key}`)
      .map((value) => value.trim())
      .filter((v) => v !== '');
    const invalid = () => problems.push({ key: question.key, code: 'answer_invalid' });
    if (given.length === 0) {
      if (question.required) problems.push({ key: question.key, code: 'answer_required' });
      continue;
    }
    const first = given[0] ?? '';
    switch (question.kind) {
      case 'short':
        if (first.length > MAX_SHORT) invalid();
        else answers[question.key] = first.replace(/\s+/g, ' ');
        break;
      case 'long':
        if (first.length > MAX_LONG) invalid();
        else answers[question.key] = first.replace(/\r\n?/g, '\n');
        break;
      case 'choice':
        if (given.length !== 1 || !question.options.includes(first)) invalid();
        else answers[question.key] = first;
        break;
      case 'choices':
        if (given.some((value) => !question.options.includes(value))) invalid();
        else answers[question.key] = question.options.filter((option) => given.includes(option));
        break;
      case 'date':
        if (!DAY.test(first) || Number.isNaN(Date.parse(`${first}T00:00:00Z`))) invalid();
        else answers[question.key] = first;
        break;
      case 'yes-no':
        if (first !== 'yes' && first !== 'no') invalid();
        else answers[question.key] = first === 'yes';
        break;
    }
  }
  return { answers, problems };
}

/** The answers a client gave, as the database keeps them. */
export const answersSchema = z.record(
  questionKey,
  z.union([z.string().max(MAX_LONG), z.array(z.string().max(200)).max(MAX_OPTIONS), z.boolean()]),
);
