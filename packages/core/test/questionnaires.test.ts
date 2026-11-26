/**
 * Questionnaires through the commands and against Postgres (ADR 0058): a
 * question keeps its key through every edit; sending copies the questions; the
 * client answers once, against that copy, and an edit made later moves no
 * answer; the one reminder goes 3 days before it closes, once.
 */
import { queries } from '@studio/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { Kernel, PortalActor } from '../src/kernel/index.ts';
import { asClient } from '../src/testing/index.ts';
import { codeOf } from './helpers.ts';
import { jobs, run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let kernel: Kernel;
let clientId: string;
let questionnaireId: string;
const NOW = new Date('2026-11-24T10:00:00Z');
const DAY = 86_400_000;

const WHO = {
  kind: 'short' as const,
  label: 'Who is coming?',
  help: '',
  required: true,
  options: [],
};
const WHERE = {
  kind: 'choice' as const,
  label: 'Where?',
  help: '',
  required: true,
  options: ['Studio', 'Outdoors'],
};
const PETS = { kind: 'yes-no' as const, label: 'Pets?', help: '', required: false, options: [] };
const QUESTIONS = [WHO, WHERE, PETS];

async function approve<T>(
  work: Promise<{ status: string; proposal?: { id: string } }>,
): Promise<T> {
  const proposed = await work;
  if (proposed.status !== 'proposed' || proposed.proposal === undefined) {
    throw new Error('A proposal was expected.');
  }
  return (await kernel.approve(proposed.proposal.id, site.owner)).output as T;
}

beforeAll(async () => {
  site = await createSiteHarness('questionnaires');
  kernel = site.kernelAt(NOW);
  clientId = (
    (await run(
      kernel.run(
        commands.client.add,
        {
          firstName: 'Eva',
          lastName: 'Huber',
          email: 'eva.questions@example.org',
          phone: null,
          street: null,
          postcode: null,
          city: null,
          country: null,
          companyId: null,
          leadSourceId: null,
          notes: null,
        },
        site.owner,
      ),
    )) as { id: string }
  ).id;
});

afterAll(async () => {
  await site.close();
});

describe('a questionnaire', () => {
  it('gives each new question a key, and keeps it through an edit', async () => {
    const saved = await run(
      kernel.run(
        commands.questionnaire.save,
        { title: 'Before your session', intro: '', questions: QUESTIONS },
        site.staff,
      ),
    );
    questionnaireId = saved.id;
    expect(saved.keys).toHaveLength(3);
    const [first, second, third] = saved.keys;
    const edited = await run(
      kernel.run(
        commands.questionnaire.save,
        {
          id: questionnaireId,
          title: 'Before your session',
          intro: '',
          questions: [
            { ...PETS, key: third },
            { ...WHO, key: first },
            { ...WHERE, key: second },
          ],
        },
        site.owner,
      ),
    );
    expect(edited.keys).toEqual([third, first, second]);
  });

  it('refuses a key it did not make, and a choice without choices', async () => {
    expect(
      await codeOf(
        kernel.run(
          commands.questionnaire.save,
          {
            id: questionnaireId,
            title: 'Before your session',
            questions: [{ ...WHO, key: 'invented' }],
          },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:question_key_unknown');
    expect(
      await codeOf(
        kernel.run(
          commands.questionnaire.save,
          { title: 'Broken', questions: [{ ...WHERE, options: ['Only one'] }] },
          site.owner,
        ),
      ),
    ).toBe('invalid_input:questions');
  });
});

describe('a sent questionnaire', () => {
  let requestId: string;
  let ref: string;
  let eva: PortalActor;

  beforeAll(async () => {
    ({ requestId } = await approve<{ requestId: string }>(
      kernel.run(
        commands.questionnaire.send,
        { questionnaireId, clientId, locale: 'en' },
        site.owner,
      ),
    ));
    const [link] = await site.db.withStudio(site.studioId, (tx) =>
      queries.portal.newestLinks(tx, 1),
    );
    if (link === undefined) throw new Error('No link was recorded.');
    expect(link.kind).toBe('questionnaire');
    ref = link.landing.split('/').at(-1) ?? '';
    eva = asClient(site.studioId, link.viewerId, clientId);
  });

  it('is sent only by the owner, by approval', async () => {
    expect(
      await codeOf(
        kernel.run(
          commands.questionnaire.send,
          { questionnaireId, clientId, locale: 'en' },
          site.staff,
        ),
      ),
    ).toMatch(/^forbidden/);
  });

  it('keeps what the client typed apart from what is wrong, and takes nothing until it is right', async () => {
    const view = await run(kernel.run(commands.questionnaire.portalView, { ref }, eva));
    const [pets, names, place] = view.questions.map((question) => `q-${question.key}`);
    const error = await kernel
      .run(
        commands.questionnaire.answer,
        { ref, form: { [names ?? '']: [''], [place ?? '']: ['On the moon'] } },
        eva,
      )
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'invalid_input',
      issues: [
        { path: view.questions[1]?.key, code: 'answer_required' },
        { path: view.questions[2]?.key, code: 'answer_invalid' },
      ],
    });
    expect(
      await run(
        kernel.run(
          commands.questionnaire.answer,
          {
            ref,
            form: {
              [names ?? '']: ['Eva and Paul'],
              [place ?? '']: ['Studio'],
              [pets ?? '']: ['no'],
            },
          },
          eva,
        ),
      ),
    ).toEqual({ answered: true });
    expect(
      await codeOf(
        kernel.run(commands.questionnaire.answer, { ref, form: { [names ?? '']: ['Again'] } }, eva),
      ),
    ).toBe('conflict:already_answered');
  });

  it('keeps the answers under the questions as they were sent, whatever the studio edits later', async () => {
    await run(
      kernel.run(
        commands.questionnaire.save,
        { id: questionnaireId, title: 'Changed', intro: '', questions: [] },
        site.owner,
      ),
    );
    const answers = await run(
      kernel.run(commands.questionnaire.answers, { requestId }, site.staff),
    );
    expect(answers.title).toBe('Before your session');
    expect(answers.questions.map((question) => question.label)).toEqual([
      'Pets?',
      'Who is coming?',
      'Where?',
    ]);
    const byLabel = Object.fromEntries(
      answers.questions.map((question) => [question.label, answers.answers?.[question.key]]),
    );
    expect(byLabel).toEqual({
      'Pets?': false,
      'Who is coming?': 'Eva and Paul',
      'Where?': 'Studio',
    });
  });
});

describe('the reminder', () => {
  it('goes once, 3 days before an unanswered questionnaire closes, with a new link', async () => {
    await run(
      kernel.run(
        commands.questionnaire.save,
        { id: questionnaireId, title: 'Before your session', intro: '', questions: [WHO] },
        site.owner,
      ),
    );
    await approve(
      kernel.run(
        commands.questionnaire.send,
        { questionnaireId, clientId, locale: 'en' },
        site.owner,
      ),
    );
    const early = site.kernelAt(new Date(NOW.getTime() + 5 * DAY));
    expect(await run(early.run(commands.questionnaire.remindDue, {}, jobs(site)))).toEqual({
      reminded: 0,
    });
    const due = site.kernelAt(new Date(NOW.getTime() + 12 * DAY));
    expect(await run(due.run(commands.questionnaire.remindDue, {}, jobs(site)))).toEqual({
      reminded: 1,
    });
    expect(await run(due.run(commands.questionnaire.remindDue, {}, jobs(site)))).toEqual({
      reminded: 0,
    });
    const [link] = await site.db.withStudio(site.studioId, (tx) =>
      queries.portal.newestLinks(tx, 1),
    );
    expect(link?.kind).toBe('questionnaire-reminder');
    expect(link?.expiresAt.getTime()).toBe(NOW.getTime() + 14 * DAY);
  });
});
