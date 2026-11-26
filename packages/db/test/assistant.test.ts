/**
 * What the database itself guarantees about the assistant (ADR 0056), whatever
 * code asks: what was said is never changed or taken back, and a conversation
 * keeps the tools it was started with. Its allowance is counted apart from the
 * other budgets.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, schema, type Database } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { failureOf, INSUFFICIENT_PRIVILEGE, openDatabase } from './helpers.ts';

const A = demoStudios.a;
const CHECK_VIOLATION = '23514';
const NOW = new Date('2026-11-24T10:00:00Z');

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

/** A conversation of the owner of studio A with one question, rolled back at the end. */
async function inConversation(
  work: (tx: Parameters<Parameters<Database['withStudio']>[1]>[0], id: string) => Promise<void>,
): Promise<void> {
  await db
    .withStudio(A.id, async (tx) => {
      const conversation = await queries.assistant.insertConversation(tx, {
        studioId: A.id,
        userId: demoPeople.ownerA.id,
        title: 'Test',
        promptVersion: 1,
      });
      await queries.assistant.appendMessage(tx, {
        studioId: A.id,
        conversationId: conversation.id,
        kind: 'question',
        blocks: [{ type: 'text', text: 'Test' }],
      });
      await work(tx, conversation.id);
      throw new Error('roll back');
    })
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.message !== 'roll back') throw error;
    });
}

describe('the assistant in the database', () => {
  it('adds messages in order, one after the other', async () => {
    await inConversation(async (tx, id) => {
      await queries.assistant.appendMessage(tx, {
        studioId: A.id,
        conversationId: id,
        kind: 'answer',
        blocks: [{ type: 'text', text: 'Answer' }],
        providerContent: '[{"type":"text","text":"Answer"}]',
        model: 'stand-in',
      });
      const messages = await queries.assistant.messagesOf(tx, id);
      expect(messages.map((message) => [message.seq, message.kind])).toEqual([
        [0, 'question'],
        [1, 'answer'],
      ]);
      expect(messages[1]?.providerContent).toBe('[{"type":"text","text":"Answer"}]');
    });
  });

  it('never lets the app change or remove what was said', async () => {
    await inConversation(async (tx, id) => {
      const change = await failureOf(() =>
        tx
          .update(schema.assistantMessages)
          .set({ blocks: [{ type: 'text', text: 'Changed' }] })
          .where(eq(schema.assistantMessages.conversationId, id)),
      );
      expect(change).toBe(INSUFFICIENT_PRIVILEGE);
    });
    await inConversation(async (tx, id) => {
      const removal = await failureOf(() =>
        tx.delete(schema.assistantMessages).where(eq(schema.assistantMessages.conversationId, id)),
      );
      expect(removal).toBe(INSUFFICIENT_PRIVILEGE);
    });
  });

  it('keeps the tools a conversation was started with', async () => {
    await inConversation(async (tx, id) => {
      await queries.assistant.setConversation(tx, id, { tools: '[{"name":"lead_list"}]' }, NOW);
      // Setting the same tools again changes nothing and is allowed.
      await queries.assistant.setConversation(tx, id, { tools: '[{"name":"lead_list"}]' }, NOW);
      const changed = await failureOf(() =>
        queries.assistant.setConversation(tx, id, { tools: '[]' }, NOW),
      );
      expect(changed).toBe(CHECK_VIOLATION);
    });
  });

  it('says why a conversation failed or paused, and only then', async () => {
    await inConversation(async (tx, id) => {
      const silent = await failureOf(() =>
        queries.assistant.setConversation(tx, id, { state: 'paused' }, NOW),
      );
      expect(silent).toBe(CHECK_VIOLATION);
    });
    await inConversation(async (tx, id) => {
      await queries.assistant.setConversation(
        tx,
        id,
        { state: 'paused', failure: 'allowance_used' },
        NOW,
      );
      const conversation = await queries.assistant.findConversation(tx, id);
      expect(conversation?.state).toBe('paused');
    });
  });

  it('counts one person’s questions since a moment', async () => {
    await inConversation(async (tx) => {
      const asked = await queries.assistant.questionsSince(
        tx,
        demoPeople.ownerA.id,
        new Date(Date.now() - 60_000),
      );
      expect(asked).toBeGreaterThanOrEqual(1);
      const before = await queries.assistant.questionsSince(
        tx,
        demoPeople.ownerA.id,
        new Date(Date.now() + 60_000),
      );
      expect(before).toBe(0);
    });
  });

  it('pays the assistant from its own allowance, apart from the other budgets', async () => {
    await inConversation(async (tx) => {
      const usage = {
        studioId: A.id,
        payer: 'platform' as const,
        model: 'claude-opus-5-5',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        latencyMs: 1,
        outcome: 'ok' as const,
      };
      const platformBefore = await queries.ai.spentBy(tx, 'platform');
      const since = new Date(Date.now() - 60_000);
      const assistantBefore = await queries.ai.spentOnSince(tx, 'assistant.chat', since);
      await queries.ai.insertAiUsage(tx, {
        ...usage,
        purpose: 'assistant.chat',
        costMicroUsd: 700,
      });
      expect(await queries.ai.spentBy(tx, 'platform')).toBe(platformBefore);
      expect(await queries.ai.spentOnSince(tx, 'assistant.chat', since)).toBe(
        assistantBefore + 700,
      );
    });
  });

  it('pays AI writing from the same allowance, one pot with the assistant', async () => {
    await inConversation(async (tx) => {
      const usage = {
        studioId: A.id,
        payer: 'platform' as const,
        model: 'claude-opus-5-5',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        latencyMs: 1,
        outcome: 'ok' as const,
      };
      const since = new Date(Date.now() - 60_000);
      const platformBefore = await queries.ai.spentBy(tx, 'platform');
      const potBefore = await queries.ai.spentOnAllowanceSince(tx, since);
      await queries.ai.insertAiUsage(tx, {
        ...usage,
        purpose: 'assistant.chat',
        costMicroUsd: 300,
      });
      await queries.ai.insertAiUsage(tx, {
        ...usage,
        purpose: 'writing.section',
        costMicroUsd: 40,
      });
      await queries.ai.insertAiUsage(tx, {
        ...usage,
        purpose: 'writing.translation',
        costMicroUsd: 2,
      });
      expect(await queries.ai.spentOnAllowanceSince(tx, since)).toBe(potBefore + 342);
      expect(await queries.ai.spentBy(tx, 'platform')).toBe(platformBefore);
    });
  });
});
