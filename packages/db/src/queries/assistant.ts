/**
 * The assistant's conversations and what was said in them (ADR 0056). A
 * message is only ever added; the tools of a conversation are set once.
 */
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm';
import type { StudioTx } from '../client.ts';
import {
  assistantConversations,
  assistantMessages,
  type AssistantBlock,
  type ConversationState,
  type MessageKind,
} from '../schema/index.ts';

export type Conversation = typeof assistantConversations.$inferSelect;
export type AssistantMessage = typeof assistantMessages.$inferSelect;

export async function insertConversation(
  tx: StudioTx,
  conversation: { studioId: string; userId: string; title: string; promptVersion: number },
): Promise<Conversation> {
  const rows = await tx.insert(assistantConversations).values(conversation).returning();
  return rows[0] as Conversation;
}

export async function findConversation(
  tx: StudioTx,
  id: string,
): Promise<Conversation | undefined> {
  const rows = await tx
    .select()
    .from(assistantConversations)
    .where(eq(assistantConversations.id, id))
    .limit(1);
  return rows[0];
}

/** The conversation, held still until the transaction ends: one answer or question at a time. */
export async function lockConversation(
  tx: StudioTx,
  id: string,
): Promise<Conversation | undefined> {
  const rows = await tx
    .select()
    .from(assistantConversations)
    .where(eq(assistantConversations.id, id))
    .for('update')
    .limit(1);
  return rows[0];
}

export async function setConversation(
  tx: StudioTx,
  id: string,
  change: {
    tools?: string;
    state?: ConversationState;
    failure?: string | null;
    questions?: number;
  },
  now: Date,
): Promise<void> {
  await tx
    .update(assistantConversations)
    .set({ ...change, updatedAt: now })
    .where(eq(assistantConversations.id, id));
}

/** Conversations, newest first: one person's, or everyone's for the owner (`userId` null). */
export async function listConversations(
  tx: StudioTx,
  filter: { userId: string | null },
  limit = 100,
): Promise<Conversation[]> {
  return tx
    .select()
    .from(assistantConversations)
    .where(filter.userId === null ? undefined : eq(assistantConversations.userId, filter.userId))
    .orderBy(desc(assistantConversations.updatedAt), desc(assistantConversations.id))
    .limit(limit);
}

/** Adds a message after the last one. Call with the conversation locked. */
export async function appendMessage(
  tx: StudioTx,
  message: {
    studioId: string;
    conversationId: string;
    kind: MessageKind;
    blocks: AssistantBlock[];
    providerContent?: string | null;
    model?: string | null;
  },
): Promise<AssistantMessage> {
  const last = await tx
    .select({ seq: sql<number | null>`max(${assistantMessages.seq})` })
    .from(assistantMessages)
    .where(eq(assistantMessages.conversationId, message.conversationId));
  const seq = (last[0]?.seq ?? -1) + 1;
  const rows = await tx
    .insert(assistantMessages)
    .values({
      ...message,
      seq,
      providerContent: message.providerContent ?? null,
      model: message.model ?? null,
    })
    .returning();
  return rows[0] as AssistantMessage;
}

export async function messagesOf(
  tx: StudioTx,
  conversationId: string,
): Promise<AssistantMessage[]> {
  return tx
    .select()
    .from(assistantMessages)
    .where(eq(assistantMessages.conversationId, conversationId))
    .orderBy(asc(assistantMessages.seq));
}

/** How many questions one person asked since a moment, in all their conversations. */
export async function questionsSince(tx: StudioTx, userId: string, since: Date): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(assistantMessages)
    .innerJoin(
      assistantConversations,
      and(
        eq(assistantConversations.studioId, assistantMessages.studioId),
        eq(assistantConversations.id, assistantMessages.conversationId),
      ),
    )
    .where(
      and(
        eq(assistantConversations.userId, userId),
        eq(assistantMessages.kind, 'question'),
        gte(assistantMessages.createdAt, since),
      ),
    );
  return rows[0]?.n ?? 0;
}
