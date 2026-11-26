/**
 * The assistant through the commands and against Postgres (ADR 0056): a
 * question is kept and handed on; a conversation is one person's, the owner
 * reads everyone's; the jobs app keeps what was said and the tools are set
 * once; the assistant runs reads at once and only proposes the rest, with
 * the person's own rights; the allowance and the hourly limit stop a question
 * before anything is spent.
 */
import { queries } from '@studio/db';
import { demoPeople } from '@studio/db/local';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QUESTIONS_PER_CONVERSATION, QUESTIONS_PER_HOUR } from '../src/assistant/domain/index.ts';
import { commands } from '../src/commands.ts';
import type { UserActor } from '../src/kernel/index.ts';
import { asAssistant, asSystem, asUser } from '../src/testing/index.ts';
import { codeOf, sql } from './helpers.ts';
import { run } from './media-helpers.ts';
import { createSiteHarness, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;
let other: UserActor;

beforeAll(async () => {
  site = await createSiteHarness('assistant-test');
  // Another person of the studio: a team member with their own conversations.
  other = asUser({
    userId: demoPeople.ownerA.id,
    email: demoPeople.ownerA.email,
    studioId: site.studioId,
    role: 'staff',
  });
});

afterAll(async () => {
  await site.close();
});

const ask = (actor: UserActor, question: string, conversationId: string | null = null) =>
  run(
    site.kernel.run(commands.assistant.ask, { conversationId, question, locale: 'en' }, actor),
  ) as Promise<{ conversationId: string }>;

const jobs = () => asSystem('jobs', site.studioId);

describe('asking the assistant', () => {
  it('keeps the question with what the model will be told, and hands it on', async () => {
    const { conversationId } = await ask(site.owner, 'How many new enquiries this week?');
    const turn = (await run(
      site.kernel.run(commands.assistant.turn, { conversationId }, jobs()),
    )) as {
      state: string;
      role: string | null;
      tools: string | null;
      messages: { kind: string; providerContent: string | null }[];
    };
    expect(turn.state).toBe('working');
    expect(turn.role).toBe('owner');
    expect(turn.tools).toBeNull();
    expect(turn.messages.map((message) => message.kind)).toEqual(['question']);
    expect(turn.messages[0]?.providerContent).toContain('<context>Today is');
    expect(turn.messages[0]?.providerContent).toContain('Europe/Vienna');
    expect(turn.messages[0]?.providerContent?.endsWith('How many new enquiries this week?')).toBe(
      true,
    );
    const outbox = await sql<{ event_name: string }>(
      `select event_name from outbox where studio_id = $1 and event_name = 'assistant/question.asked'`,
      [site.studioId],
    );
    expect(outbox.length).toBeGreaterThanOrEqual(1);
  });

  it('takes one question at a time, and keeps the tools of the first answer', async () => {
    const { conversationId } = await ask(site.owner, 'Which galleries are open?');
    expect(await codeOf(ask(site.owner, 'And which closed?', conversationId))).toBe(
      'conflict:assistant_busy',
    );
    const tools = '[{"name":"gallery_list"}]';
    await run(
      site.kernel.run(
        commands.assistant.record,
        {
          conversationId,
          tools,
          message: {
            kind: 'answer',
            blocks: [{ type: 'text', text: 'Two galleries are open.' }],
            providerContent: '[{"type":"text","text":"Two galleries are open."}]',
            model: 'stand-in',
          },
          state: 'idle',
          failure: null,
        },
        jobs(),
      ),
    );
    expect(
      await codeOf(
        site.kernel.run(commands.assistant.record, { conversationId, tools: '[]' }, jobs()),
      ),
    ).toBe('conflict:tools_are_fixed');
    await ask(site.owner, 'And which closed?', conversationId);
    const view = (await run(
      site.kernel.run(commands.assistant.conversation, { conversationId }, site.owner),
    )) as { mine: boolean; state: string; messages: { kind: string }[] };
    expect(view.mine).toBe(true);
    expect(view.state).toBe('working');
    expect(view.messages.map((message) => message.kind)).toEqual([
      'question',
      'answer',
      'question',
    ]);
  });

  it('ends a conversation after its last question', async () => {
    const { conversationId } = await ask(site.owner, 'A long conversation');
    await site.db.withStudio(site.studioId, (tx) =>
      queries.assistant.setConversation(
        tx,
        conversationId,
        { state: 'idle', questions: QUESTIONS_PER_CONVERSATION },
        new Date(),
      ),
    );
    expect(await codeOf(ask(site.owner, 'One more?', conversationId))).toBe(
      'conflict:conversation_full',
    );
  });
});

describe('whose conversations', () => {
  it('a person reads their own; the owner reads everyone’s, and asks only in their own', async () => {
    const { conversationId } = await ask(other, 'What is on my calendar today?');
    const mine = (await run(
      site.kernel.run(commands.assistant.conversations, { everyone: false }, other),
    )) as { id: string }[];
    expect(mine.map((row) => row.id)).toEqual([conversationId]);
    // The owner's own list does not hold it; the list of everyone's does, with whose it is.
    const ownersOwn = (await run(
      site.kernel.run(commands.assistant.conversations, { everyone: false }, site.owner),
    )) as { id: string }[];
    expect(ownersOwn.map((row) => row.id)).not.toContain(conversationId);
    const everyone = (await run(
      site.kernel.run(commands.assistant.conversations, { everyone: true }, site.owner),
    )) as { id: string; person: string | null }[];
    expect(everyone.find((row) => row.id === conversationId)?.person).toBeDefined();
    const read = (await run(
      site.kernel.run(commands.assistant.conversation, { conversationId }, site.owner),
    )) as { mine: boolean };
    expect(read.mine).toBe(false);
    await site.db.withStudio(site.studioId, (tx) =>
      queries.assistant.setConversation(tx, conversationId, { state: 'idle' }, new Date()),
    );
    expect(await codeOf(ask(site.owner, 'May I?', conversationId))).toBe('not_found:conversation');
  });

  it('a team member reads nobody else’s', async () => {
    const { conversationId } = await ask(site.owner, 'Owner only');
    expect(
      await codeOf(site.kernel.run(commands.assistant.conversation, { conversationId }, other)),
    ).toBe('not_found:conversation');
    expect(
      await codeOf(site.kernel.run(commands.assistant.conversations, { everyone: true }, other)),
    ).toBe('forbidden');
  });
});

describe('the assistant as a door', () => {
  const assistantFor = (role: 'owner' | 'staff' | 'assistant') =>
    asAssistant({ userId: demoPeople.ownerB.id, studioId: site.studioId, role });

  it('runs a read at once, and only proposes a write', async () => {
    const leads = await site.kernel.run(commands.lead.list, { view: 'new' }, assistantFor('owner'));
    expect(leads.status).toBe('done');
    const added = await site.kernel.run(
      commands.lead.add,
      {
        name: 'Rita Example',
        email: 'rita.assistant@example.org',
        phone: null,
        companyName: null,
        leadSourceId: null,
        message: null,
      },
      assistantFor('owner'),
    );
    expect(added.status).toBe('proposed');
    const after = await site.kernel.run(commands.lead.list, { view: 'new' }, site.owner);
    expect(JSON.stringify(after)).not.toContain('rita.assistant@example.org');
    // The person approves it in the app, and only then is it added.
    if (added.status !== 'proposed') throw new Error('A proposal was expected.');
    await site.kernel.approve(added.proposal.id, site.owner);
    const approved = await site.kernel.run(commands.lead.list, { view: 'new' }, site.owner);
    expect(JSON.stringify(approved)).toContain('rita.assistant@example.org');
  });

  it('never has more rights than the person, and never touches what is closed to it', async () => {
    expect(
      await codeOf(
        site.kernel.run(
          commands.lead.add,
          {
            name: 'Nobody',
            email: 'nobody@example.org',
            phone: null,
            companyName: null,
            leadSourceId: null,
            message: null,
          },
          assistantFor('assistant'),
        ),
      ),
    ).toBe('forbidden');
    expect(
      await codeOf(
        site.kernel.run(
          commands.assistant.ask,
          {
            conversationId: null,
            question: 'Ask yourself',
            locale: 'en',
          },
          assistantFor('owner'),
        ),
      ),
    ).toBe('forbidden');
    expect(await codeOf(site.kernel.run(commands.member.list, {}, assistantFor('owner')))).toBe(
      'forbidden',
    );
  });
});

describe('the limits', () => {
  it('pauses for the rest of the month once the allowance is used', async () => {
    const paused = await createSiteHarness('assistant-allowance');
    try {
      await paused.db.withStudio(paused.studioId, (tx) =>
        queries.ai.insertAiUsage(tx, {
          studioId: paused.studioId,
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
      expect(
        await codeOf(
          paused.kernel.run(
            commands.assistant.ask,
            { conversationId: null, question: 'Anything?', locale: 'en' },
            paused.owner,
          ),
        ),
      ).toBe('conflict:allowance_used');
    } finally {
      await paused.close();
    }
  });

  it(`takes ${String(QUESTIONS_PER_HOUR)} questions an hour from one person`, async () => {
    const busy = await createSiteHarness('assistant-hourly');
    try {
      for (let n = 0; n < QUESTIONS_PER_HOUR; n += 1) {
        await run(
          busy.kernel.run(
            commands.assistant.ask,
            { conversationId: null, question: `Question ${String(n)}`, locale: 'en' },
            busy.owner,
          ),
        );
      }
      expect(
        await codeOf(
          busy.kernel.run(
            commands.assistant.ask,
            { conversationId: null, question: 'One too many', locale: 'en' },
            busy.owner,
          ),
        ),
      ).toBe('conflict:too_many_questions');
    } finally {
      await busy.close();
    }
  });
});
