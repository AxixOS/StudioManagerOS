/**
 * Reading conversations with the assistant (ADR 0056). A person reads their
 * own; the owner reads everyone's, read only, with every command the
 * assistant called and what came of it. A proposal is shown as its card:
 * the facts a person approves, and where it stands now.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { actorHolds, CommandError, defineCommand } from '../../kernel/index.ts';
import { TOOL_OUTCOMES } from '../domain/blocks.ts';
import { nextMonthStart } from '../domain/limits.ts';

type Conversation = NonNullable<Awaited<ReturnType<typeof queries.assistant.findConversation>>>;

const stateSchema = z.enum(['idle', 'working', 'failed', 'paused']);

const summaryDto = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  state: stateSchema,
  questions: z.int(),
  updatedAt: z.iso.datetime(),
  /** Whose it is: only on the owner's list of everyone's. */
  person: z.string().nullable(),
});

/** A block as the screen shows it: what the model was given back stays with the record. */
const shownBlock = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: z.string() }),
  z.strictObject({ type: z.literal('tool_use'), id: z.string(), command: z.string() }),
  z.strictObject({
    type: z.literal('tool_result'),
    toolUseId: z.string(),
    command: z.string(),
    outcome: z.enum(TOOL_OUTCOMES),
    proposalId: z.uuid().nullable(),
    code: z.string().nullable(),
  }),
  z.strictObject({ type: z.literal('notice'), code: z.string() }),
]);

const proposalCard = z.strictObject({
  id: z.uuid(),
  command: z.string(),
  status: z.enum(['pending', 'executed', 'dismissed', 'failed', 'expired']),
  facts: z.array(z.strictObject({ key: z.string(), value: z.string() })),
});

function mayRead(
  conversation: Conversation | undefined,
  actor: Parameters<typeof actorHolds>[0],
): conversation is Conversation {
  if (conversation === undefined || actor.kind !== 'user') return false;
  return conversation.userId === actor.userId || actorHolds(actor, 'assistant:history');
}

export const assistantConversations = defineCommand({
  name: 'assistant.conversations',
  summary:
    'List conversations with the assistant: the person’s own, or, for the owner, everyone’s.',
  input: z.strictObject({ everyone: z.boolean().default(false) }),
  output: z.array(summaryDto),
  permission: 'assistant:use',
  effect: 'read',
  async handler(ctx, { everyone }) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'a_person_reads');
    if (everyone && !actorHolds(ctx.actor, 'assistant:history')) {
      throw new CommandError('forbidden');
    }
    const [rows, people] = await Promise.all([
      queries.assistant.listConversations(ctx.tx, {
        userId: everyone ? null : ctx.actor.userId,
      }),
      everyone ? queries.members.listMembers(ctx.tx) : Promise.resolve([]),
    ]);
    const named = new Map(people.map((member) => [member.userId, member.email]));
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      state: row.state,
      questions: row.questions,
      updatedAt: row.updatedAt.toISOString(),
      person: everyone ? (named.get(row.userId) ?? null) : null,
    }));
  },
});

export const assistantConversation = defineCommand({
  name: 'assistant.conversation',
  summary:
    'Read one conversation with the assistant, with the cards of what it proposed and where each stands.',
  input: z.strictObject({ conversationId: z.uuid() }),
  output: z.strictObject({
    id: z.uuid(),
    title: z.string(),
    state: stateSchema,
    failure: z.string().nullable(),
    /** Whether it is the reader's own, so they may ask in it. */
    mine: z.boolean(),
    person: z.string().nullable(),
    /** When a paused assistant answers again. */
    pausedUntil: z.iso.datetime().nullable(),
    messages: z.array(
      z.strictObject({
        id: z.uuid(),
        kind: z.enum(['question', 'answer', 'results', 'notice']),
        createdAt: z.iso.datetime(),
        blocks: z.array(shownBlock),
      }),
    ),
    proposals: z.array(proposalCard),
  }),
  permission: 'assistant:use',
  effect: 'read',
  async handler(ctx, { conversationId }) {
    const conversation = await queries.assistant.findConversation(ctx.tx, conversationId);
    if (!mayRead(conversation, ctx.actor)) throw new CommandError('not_found', 'conversation');
    const [messages, people] = await Promise.all([
      queries.assistant.messagesOf(ctx.tx, conversation.id),
      queries.members.listMembers(ctx.tx),
    ]);
    const proposalIds = messages.flatMap((message) =>
      message.blocks.flatMap((block) =>
        block.type === 'tool_result' && block.proposalId !== null ? [block.proposalId] : [],
      ),
    );
    const proposals = [];
    for (const id of new Set(proposalIds)) {
      const proposal = await queries.proposals.findProposal(ctx.tx, id);
      if (proposal === undefined) continue;
      const expired = proposal.status === 'pending' && proposal.expiresAt <= ctx.now;
      proposals.push({
        id: proposal.id,
        command: proposal.command,
        status: expired ? ('expired' as const) : proposal.status,
        facts: (proposal.preview as { facts: { key: string; value: string }[] }).facts,
      });
    }
    const mine = ctx.actor.kind === 'user' && conversation.userId === ctx.actor.userId;
    return {
      id: conversation.id,
      title: conversation.title,
      state: conversation.state,
      failure: conversation.failure,
      mine,
      person: people.find((member) => member.userId === conversation.userId)?.email ?? null,
      pausedUntil:
        conversation.state === 'paused' && conversation.failure === 'allowance_used'
          ? nextMonthStart(ctx.now).toISOString()
          : null,
      messages: messages.map((message) => ({
        id: message.id,
        kind: message.kind,
        createdAt: message.createdAt.toISOString(),
        blocks: message.blocks.map((block) => {
          switch (block.type) {
            case 'tool_use':
              return { type: block.type, id: block.id, command: block.command };
            case 'tool_result':
              return {
                type: block.type,
                toolUseId: block.toolUseId,
                command: block.command,
                outcome: block.outcome,
                proposalId: block.proposalId,
                code: block.code,
              };
            default:
              return block;
          }
        }),
      })),
      proposals,
    };
  },
});
