/**
 * Asking the assistant (ADR 0056). A question is kept and handed to the jobs
 * app, which answers it: the model is never called in a request. The
 * monthly allowance, the hourly limit and the length of a conversation are
 * checked here, before anything is spent.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { questionForModel } from '../domain/blocks.ts';
import {
  ASSISTANT_MONTHLY_MICRO_USD,
  ASSISTANT_PROMPT_VERSION,
  monthStart,
  QUESTION_MAX_CHARS,
  QUESTIONS_PER_CONVERSATION,
  QUESTIONS_PER_HOUR,
  titleOf,
} from '../domain/limits.ts';

const HOUR = 60 * 60 * 1000;

export const assistantAsk = defineCommand({
  name: 'assistant.ask',
  summary:
    'Ask the assistant a question, in a new conversation or a running one; the jobs app answers it.',
  input: z.strictObject({
    conversationId: z.uuid().nullable(),
    question: z.string().trim().min(1).max(QUESTION_MAX_CHARS),
    locale: z.enum(['de', 'en']),
  }),
  output: z.strictObject({ conversationId: z.uuid() }),
  permission: 'assistant:use',
  effect: 'write',
  // The question may name clients; the audit log keeps only where it went and how long it was.
  redact: (input) => ({
    conversationId: input.conversationId,
    length: input.question.length,
    locale: input.locale,
  }),
  async handler(ctx, input) {
    if (ctx.actor.kind !== 'user') throw new CommandError('forbidden', 'a_person_asks');
    const userId = ctx.actor.userId;

    // The allowance first: a paused assistant takes no question at all.
    // One pot with AI writing (ADR 0061).
    const spent = await queries.ai.spentOnAllowanceSince(ctx.tx, monthStart(ctx.now));
    if (spent >= ASSISTANT_MONTHLY_MICRO_USD) throw new CommandError('conflict', 'allowance_used');
    const asked = await queries.assistant.questionsSince(
      ctx.tx,
      userId,
      new Date(ctx.now.getTime() - HOUR),
    );
    if (asked >= QUESTIONS_PER_HOUR) throw new CommandError('conflict', 'too_many_questions');

    let conversation;
    if (input.conversationId === null) {
      conversation = await queries.assistant.insertConversation(ctx.tx, {
        studioId: ctx.studioId,
        userId,
        title: titleOf(input.question),
        promptVersion: ASSISTANT_PROMPT_VERSION,
      });
    } else {
      conversation = await queries.assistant.lockConversation(ctx.tx, input.conversationId);
      // Somebody else's conversation is not there for this person, even for the owner who may read it.
      if (conversation?.userId !== userId) throw new CommandError('not_found', 'conversation');
      if (conversation.state === 'working') throw new CommandError('conflict', 'assistant_busy');
      if (conversation.questions >= QUESTIONS_PER_CONVERSATION) {
        throw new CommandError('conflict', 'conversation_full');
      }
    }

    const studio = await queries.studios.currentStudio(ctx.tx, ctx.studioId);
    if (studio === undefined) throw new CommandError('not_found', 'studio');
    const message = await queries.assistant.appendMessage(ctx.tx, {
      studioId: ctx.studioId,
      conversationId: conversation.id,
      kind: 'question',
      blocks: [{ type: 'text', text: input.question }],
      // What the model is given, kept as it was the day it was asked.
      providerContent: questionForModel({
        text: input.question,
        now: ctx.now,
        timeZone: studio.timeZone,
        locale: input.locale,
      }),
    });
    await queries.assistant.setConversation(
      ctx.tx,
      conversation.id,
      { state: 'working', failure: null, questions: conversation.questions + 1 },
      ctx.now,
    );
    ctx.entity('assistant-conversation', conversation.id);
    await ctx.emit('assistant/question.asked', {
      studioId: ctx.studioId,
      conversationId: conversation.id,
      messageId: message.id,
    });
    return { conversationId: conversation.id };
  },
});
