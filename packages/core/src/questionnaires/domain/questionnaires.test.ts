import { describe, expect, it } from 'vitest';
import { questionsSchema, readAnswers, type Question } from './questions.ts';

const question = (over: Partial<Question> & Pick<Question, 'key' | 'kind'>): Question => ({
  label: 'A question',
  help: '',
  required: false,
  options: [],
  ...over,
});

const QUESTIONS: Question[] = [
  question({ key: 'names001', kind: 'short', label: 'Who is coming?', required: true }),
  question({ key: 'story001', kind: 'long', label: 'Anything we should know?' }),
  question({ key: 'place001', kind: 'choice', options: ['Studio', 'Outdoors'], required: true }),
  question({ key: 'looks001', kind: 'choices', options: ['Black and white', 'Colour', 'Both'] }),
  question({ key: 'birth001', kind: 'date' }),
  question({ key: 'pets0001', kind: 'yes-no' }),
];

const formOf =
  (values: Record<string, string | string[]>) =>
  (name: string): string[] => {
    const value = values[name];
    return value === undefined ? [] : Array.isArray(value) ? value : [value];
  };

describe('the questions of a questionnaire', () => {
  it('each have their own key, and choices where there is a choice and only there', () => {
    expect(questionsSchema.safeParse(QUESTIONS).success).toBe(true);
    const codes = (questions: unknown) =>
      questionsSchema.safeParse(questions).error?.issues.map((issue) => issue.message);
    expect(codes([QUESTIONS[0], QUESTIONS[0]])).toEqual(['question_key_twice']);
    expect(codes([question({ key: 'onlyone1', kind: 'choice', options: ['Yes'] })])).toEqual([
      'question_needs_options',
    ]);
    expect(codes([question({ key: 'textopts', kind: 'short', options: ['a', 'b'] })])).toEqual([
      'question_has_options',
    ]);
    expect(codes([question({ key: 'twiceopt', kind: 'choices', options: ['a', 'a'] })])).toEqual([
      'question_option_twice',
    ]);
    expect(questionsSchema.safeParse([{ ...QUESTIONS[0], key: 'q1' }]).success).toBe(false);
  });
});

describe("a client's answers", () => {
  it('are read by question key, in the shape each kind keeps', () => {
    const { answers, problems } = readAnswers(
      QUESTIONS,
      formOf({
        'q-names001': '  Eva   and Paul ',
        'q-story001': 'Line one\r\nLine two',
        'q-place001': 'Outdoors',
        'q-looks001': ['Both', 'Black and white'],
        'q-birth001': '2026-03-14',
        'q-pets0001': 'yes',
        'q-unknown1': 'ignored',
      }),
    );
    expect(problems).toEqual([]);
    expect(answers).toEqual({
      names001: 'Eva and Paul',
      story001: 'Line one\nLine two',
      place001: 'Outdoors',
      looks001: ['Black and white', 'Both'],
      birth001: '2026-03-14',
      pets0001: true,
    });
  });

  it('name a required question left empty, and an answer that is not one of the choices', () => {
    const { answers, problems } = readAnswers(
      QUESTIONS,
      formOf({
        'q-names001': '   ',
        'q-place001': 'On the moon',
        'q-looks001': ['Colour', 'Sepia'],
        'q-birth001': '14.03.2026',
        'q-pets0001': 'maybe',
      }),
    );
    expect(problems).toEqual([
      { key: 'names001', code: 'answer_required' },
      { key: 'place001', code: 'answer_invalid' },
      { key: 'looks001', code: 'answer_invalid' },
      { key: 'birth001', code: 'answer_invalid' },
      { key: 'pets0001', code: 'answer_invalid' },
    ]);
    expect(answers).toEqual({});
  });

  it('leave a question that was not answered out, rather than keeping it empty', () => {
    const { answers } = readAnswers(
      QUESTIONS,
      formOf({ 'q-names001': 'Eva', 'q-place001': 'Studio', 'q-pets0001': 'no' }),
    );
    expect(answers).toEqual({ names001: 'Eva', place001: 'Studio', pets0001: false });
  });
});
