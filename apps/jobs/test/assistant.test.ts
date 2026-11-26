/**
 * The assistant's job against Postgres (ADR 0056): it answers a question
 * through the studio's commands, step by step, and keeps everything said.
 * Whatever the model calls, a read runs and anything else waits for a person;
 * a command it was not offered is refused; a used-up allowance pauses it; and
 * a failed answer leaves the conversation able to go on.
 */
import { standInModel, type ChatBlock, type Model } from '@studio/ai';
import { commands } from '@studio/core';
import { queries } from '@studio/db';
import { inject } from 'vitest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answer, giveUp } from '../src/functions/assistant/reply.ts';
import {
  asJobs,
  done,
  newStudio,
  openBench,
  type Bench,
  type Studio,
} from './onboarding-helpers.ts';

let bench: Bench;

beforeAll(async () => {
  bench = await openBench(inject('postgres').appUrl);
});

afterAll(async () => {
  await bench.close();
});

/** The job system's steps, run at once and in order. */
const steps = { run: <T>(_name: string, work: () => Promise<T>) => work() };

async function ask(studio: Studio, question: string): Promise<string> {
  const { conversationId } = await done(
    bench.kernel.run(
      commands.assistant.ask,
      { conversationId: null, question, locale: 'en' },
      studio.owner,
    ),
  );
  return conversationId;
}

const conversationOf = (studio: Studio, conversationId: string) =>
  done(bench.kernel.run(commands.assistant.conversation, { conversationId }, studio.owner));

describe('answering a question', () => {
  it('reads through a command and answers from what it returned', async () => {
    const studio = await newStudio(bench);
    await done(
      bench.kernel.run(
        commands.lead.add,
        {
          name: 'Ida Example',
          email: 'ida@example.org',
          phone: null,
          companyName: null,
          leadSourceId: null,
          message: 'A family session, please.',
        },
        studio.owner,
      ),
    );
    const conversationId = await ask(studio, 'How many new enquiries this week?');
    expect(await answer(bench.deps(), steps, studio.studioId, conversationId)).toBe('answered');
    const view = await conversationOf(studio, conversationId);
    expect(view.state).toBe('idle');
    expect(view.messages.map((message) => message.kind)).toEqual([
      'question',
      'answer',
      'results',
      'answer',
    ]);
    expect(view.messages[2]?.blocks).toEqual([
      expect.objectContaining({ type: 'tool_result', command: 'lead.list', outcome: 'done' }),
    ]);
    expect(view.messages[3]?.blocks).toEqual([
      { type: 'text', text: 'You have 1 new enquiry this week.' },
    ]);
    // The tools were kept with the conversation, and the call is in the ledger.
    const turn = await done(
      bench.kernel.run(commands.assistant.turn, { conversationId }, asJobs(studio.studioId)),
    );
    expect(JSON.parse(turn.tools ?? '[]')).toContainEqual(
      expect.objectContaining({ name: 'lead_list' }),
    );
    const calls = await bench.db.withStudio(studio.studioId, (tx) =>
      queries.ai.callsOf(tx, 'assistant.chat'),
    );
    expect(calls).toHaveLength(2);
  });

  it('lets a write wait for a person, and refuses what it was not offered', async () => {
    const studio = await newStudio(bench);
    // A model that calls three things at once: a write, a closed command, and a made-up tool.
    const reckless: Model = {
      complete: (request) => standInModel().complete(request),
      converse: async (request) => {
        const blocks: ChatBlock[] =
          request.turns.length === 1
            ? [
                {
                  type: 'tool_use',
                  id: 'call-1',
                  name: 'lead_add',
                  input: {
                    name: 'Planted Lead',
                    email: 'planted@example.org',
                    phone: null,
                    companyName: null,
                    leadSourceId: null,
                    message: null,
                  },
                },
                { type: 'tool_use', id: 'call-2', name: 'member_list', input: {} },
                { type: 'tool_use', id: 'call-3', name: 'database_query', input: {} },
              ]
            : [{ type: 'text', text: 'Done.' }];
        return {
          ...(await standInModel().converse(request)),
          blocks,
          content: JSON.stringify(blocks),
          stop: request.turns.length === 1 ? 'tool_use' : 'end',
        };
      },
    };
    const conversationId = await ask(studio, 'Add a lead.');
    await answer(bench.deps(reckless), steps, studio.studioId, conversationId);
    const view = await conversationOf(studio, conversationId);
    const results = view.messages[2]?.blocks ?? [];
    expect(results).toEqual([
      expect.objectContaining({ command: 'lead.add', outcome: 'proposed' }),
      expect.objectContaining({ command: 'member.list', outcome: 'refused', code: 'unknown_tool' }),
      expect.objectContaining({ outcome: 'refused', code: 'unknown_tool' }),
    ]);
    expect(view.proposals).toEqual([
      expect.objectContaining({ command: 'lead.add', status: 'pending' }),
    ]);
    const leads = await done(bench.kernel.run(commands.lead.list, { view: 'new' }, studio.owner));
    expect(leads.leads).toHaveLength(0);
  });

  it('pauses once the month’s allowance is used, and says so', async () => {
    const studio = await newStudio(bench);
    const conversationId = await ask(studio, 'How many new enquiries this week?');
    await bench.db.withStudio(studio.studioId, (tx) =>
      queries.ai.insertAiUsage(tx, {
        studioId: studio.studioId,
        purpose: 'assistant.chat',
        payer: 'platform',
        model: 'claude-opus-5-5',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costMicroUsd: 10_000_000,
        latencyMs: 1,
        outcome: 'ok',
      }),
    );
    expect(await answer(bench.deps(), steps, studio.studioId, conversationId)).toBe('paused');
    const view = await conversationOf(studio, conversationId);
    expect(view.state).toBe('paused');
    expect(view.pausedUntil).not.toBeNull();
    expect(view.messages.at(-1)?.blocks).toEqual([{ type: 'notice', code: 'allowance_used' }]);
  });

  it('after a failure, answers what was called as not run, so the conversation can go on', async () => {
    const studio = await newStudio(bench);
    const conversationId = await ask(studio, 'How many new enquiries this week?');
    await done(
      bench.kernel.run(
        commands.assistant.record,
        {
          conversationId,
          message: {
            kind: 'answer',
            blocks: [
              { type: 'tool_use', id: 'call-1', command: 'lead.list', input: { view: 'new' } },
            ],
            providerContent: '[]',
            model: 'stand-in',
          },
        },
        asJobs(studio.studioId),
      ),
    );
    await giveUp(bench.deps(), studio.studioId, conversationId);
    const view = await conversationOf(studio, conversationId);
    expect(view.state).toBe('failed');
    expect(view.messages.map((message) => message.kind)).toEqual([
      'question',
      'answer',
      'results',
      'notice',
    ]);
    expect(view.messages[2]?.blocks).toEqual([
      expect.objectContaining({ toolUseId: 'call-1', outcome: 'failed', code: 'not_run' }),
    ]);
    // The person may ask again in it.
    await done(
      bench.kernel.run(
        commands.assistant.ask,
        { conversationId, question: 'Again?', locale: 'en' },
        studio.owner,
      ),
    );
  });
});
