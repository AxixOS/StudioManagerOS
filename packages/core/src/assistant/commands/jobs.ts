/**
 * The jobs app's side of the assistant (ADR 0056): what it needs to answer a
 * question, and keeping what was said. It calls the studio's commands itself,
 * as the assistant, through the kernel; these two only read and write the
 * conversation.
 */
import { MEMBER_ROLES, queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { blocksSchema, storedBlockSchema } from '../domain/blocks.ts';

const stateSchema = z.enum(['idle', 'working', 'failed', 'paused']);

export const assistantTurn = defineCommand({
  name: 'assistant.turn',
  summary:
    'Load a conversation for its answer: who asked, their role now, its prompt, its tools and everything said.',
  input: z.strictObject({ conversationId: z.uuid() }),
  output: z.strictObject({
    userId: z.uuid(),
    /** The person's role in the studio now, or `null` once they are no longer a member. */
    role: z.enum(MEMBER_ROLES).nullable(),
    state: stateSchema,
    promptVersion: z.int(),
    /** The tool definitions as sent, or `null` before the first answer. */
    tools: z.string().nullable(),
    messages: z.array(
      z.strictObject({
        id: z.uuid(),
        kind: z.enum(['question', 'answer', 'results', 'notice']),
        blocks: z.array(storedBlockSchema),
        providerContent: z.string().nullable(),
        model: z.string().nullable(),
      }),
    ),
  }),
  permission: 'assistant:reply',
  effect: 'read',
  async handler(ctx, { conversationId }) {
    const conversation = await queries.assistant.findConversation(ctx.tx, conversationId);
    if (conversation === undefined) throw new CommandError('not_found', 'conversation');
    const [member, messages] = await Promise.all([
      queries.members.findMemberByUser(ctx.tx, conversation.userId),
      queries.assistant.messagesOf(ctx.tx, conversation.id),
    ]);
    return {
      userId: conversation.userId,
      role: member?.role ?? null,
      state: conversation.state,
      promptVersion: conversation.promptVersion,
      tools: conversation.tools,
      messages: messages.map((message) => ({
        id: message.id,
        kind: message.kind,
        blocks: message.blocks,
        providerContent: message.providerContent,
        model: message.model,
      })),
    };
  },
});

export const assistantRecord = defineCommand({
  name: 'assistant.record',
  summary:
    'Keep what was said in a conversation: the model’s answer as written, the results of what it called, or a notice; and where the conversation stands.',
  input: z
    .strictObject({
      conversationId: z.uuid(),
      /** The tool definitions it is answered with: set by the first answer, the same ever after. */
      tools: z.string().max(1_000_000).optional(),
      message: z
        .strictObject({
          kind: z.enum(['answer', 'results', 'notice']),
          blocks: blocksSchema,
          providerContent: z.string().max(2_000_000).nullable(),
          model: z.string().max(100).nullable(),
        })
        .optional(),
      state: stateSchema.optional(),
      failure: z.string().max(100).nullable().optional(),
    })
    .refine((input) => (input.message?.kind === 'answer') === (input.message?.model != null), {
      message: 'only_answers_have_a_model',
      path: ['message', 'model'],
    }),
  output: z.strictObject({ messageId: z.uuid().nullable() }),
  permission: 'assistant:reply',
  effect: 'write',
  // What was said is in the conversation itself; the audit log notes only that something was kept.
  redact: (input) => ({
    conversationId: input.conversationId,
    tools: input.tools === undefined ? undefined : 'set',
    kind: input.message?.kind,
    state: input.state,
    failure: input.failure,
  }),
  async handler(ctx, input) {
    const conversation = await queries.assistant.lockConversation(ctx.tx, input.conversationId);
    if (conversation === undefined) throw new CommandError('not_found', 'conversation');
    if (
      input.tools !== undefined &&
      conversation.tools !== null &&
      input.tools !== conversation.tools
    ) {
      throw new CommandError('conflict', 'tools_are_fixed');
    }
    let messageId: string | null = null;
    if (input.message !== undefined) {
      const kept = await queries.assistant.appendMessage(ctx.tx, {
        studioId: ctx.studioId,
        conversationId: conversation.id,
        kind: input.message.kind,
        blocks: input.message.blocks,
        providerContent: input.message.providerContent,
        model: input.message.model,
      });
      messageId = kept.id;
    }
    const change = {
      ...(input.tools !== undefined && conversation.tools === null ? { tools: input.tools } : {}),
      ...(input.state === undefined ? {} : { state: input.state }),
      ...(input.failure === undefined ? {} : { failure: input.failure }),
    };
    if (Object.keys(change).length > 0 || messageId !== null) {
      await queries.assistant.setConversation(ctx.tx, conversation.id, change, ctx.now);
    }
    ctx.entity('assistant-conversation', conversation.id);
    return { messageId };
  },
});
