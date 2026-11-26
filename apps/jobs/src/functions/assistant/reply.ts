/**
 * Answering a question asked of the assistant (ADR 0056). The model is called
 * here and nowhere else, one step at a time: it answers, or calls commands and
 * waits for their results. Each command runs through the kernel as the
 * assistant, with the rights of the person it acts for, so a read runs and
 * everything else becomes a proposal a person approves in the app. Every
 * model call and every round of commands is its own step, so a retry repeats
 * neither, and everything said is kept as it was said.
 */
import type { Ai, ChatBlock, ChatTool, ChatTurn } from '@studio/ai';
import { allCommands, commands, parseEvent, registry } from '@studio/core';
import {
  commandOfTool,
  isOpenToAssistant,
  resultForModel,
  STEPS_PER_ANSWER,
  toolNameOf,
  toolsFor,
  type Notice,
  type ToolOutcome,
} from '@studio/core/assistant';
import { isCommandError, type AssistantActor, type Kernel } from '@studio/core/kernel';
import type { AssistantBlock } from '@studio/db';

/** A block as the record command takes it: a notice names one of today's codes. */
type RecordBlock = Exclude<AssistantBlock, { type: 'notice' }> | { type: 'notice'; code: Notice };
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

type Deps = { kernel: Kernel; ai: Ai };

type Turn = Awaited<ReturnType<typeof readTurn>>;

const readTurn = (c: Deps, studioId: string, conversationId: string) =>
  runAsJobs(c.kernel.run(commands.assistant.turn, { conversationId }, asJobs(studioId)));

type Stored = Turn['messages'][number];

/** What was said, as every model is given it. A notice is the assistant's own, and is not. */
export function turnsOf(messages: readonly Stored[]): ChatTurn[] {
  return messages.flatMap((message): ChatTurn[] => {
    switch (message.kind) {
      case 'question': {
        const text = message.blocks
          .map((block) => (block.type === 'text' ? block.text : ''))
          .join('');
        return [{ role: 'question', text: message.providerContent ?? text }];
      }
      case 'answer':
        return [
          {
            role: 'answer',
            content: message.providerContent ?? '[]',
            blocks: message.blocks.flatMap((block): ChatBlock[] => {
              if (block.type === 'text') return [{ type: 'text', text: block.text }];
              if (block.type === 'tool_use') {
                return [
                  {
                    type: 'tool_use',
                    id: block.id,
                    name: toolNameOf(block.command),
                    input: block.input,
                  },
                ];
              }
              return [];
            }),
          },
        ];
      case 'results':
        return [
          {
            role: 'results',
            results: message.blocks.flatMap((block) =>
              block.type === 'tool_result'
                ? [
                    {
                      toolUseId: block.toolUseId,
                      content: block.content,
                      isError: block.outcome === 'refused' || block.outcome === 'failed',
                    },
                  ]
                : [],
            ),
          },
        ];
      case 'notice':
        return [];
    }
  });
}

/** Keeps a message, and where the conversation stands now. */
async function keep(
  c: Deps,
  studioId: string,
  conversationId: string,
  change: {
    tools?: string;
    message?: {
      kind: 'answer' | 'results' | 'notice';
      blocks: RecordBlock[];
      providerContent: string | null;
      model: string | null;
    };
    state?: 'idle' | 'working' | 'failed' | 'paused';
    failure?: string | null;
  },
): Promise<void> {
  await runAsJobs(
    c.kernel.run(commands.assistant.record, { conversationId, ...change }, asJobs(studioId)),
  );
}

const notice = (code: Notice) => ({
  kind: 'notice' as const,
  blocks: [{ type: 'notice' as const, code }],
  providerContent: null,
  model: null,
});

/** Runs one command the model called, as the assistant, and says what came of it. */
async function runTool(
  c: Deps,
  actor: AssistantActor,
  offered: ReadonlySet<string>,
  call: { name: string; input: unknown },
): Promise<{ command: string; outcome: ToolOutcome }> {
  const name = commandOfTool(call.name);
  const command = name === undefined ? undefined : registry.get(name);
  // Only what the conversation was offered, and only what is open to the assistant at all.
  if (command === undefined || !offered.has(call.name) || !isOpenToAssistant(command)) {
    return { command: name ?? call.name, outcome: { outcome: 'refused', code: 'unknown_tool' } };
  }
  try {
    // The kernel holds what the model sent to the command’s own schema, as for every door.
    const result = await c.kernel.run(command, call.input, actor);
    if (result.status === 'done') {
      return { command: command.name, outcome: { outcome: 'done', output: result.output } };
    }
    return {
      command: command.name,
      outcome: {
        outcome: 'proposed',
        proposalId: result.proposal.id,
        preview: result.proposal.preview,
      },
    };
  } catch (error) {
    if (!isCommandError(error)) throw error;
    const code = error.reason === undefined ? error.code : `${error.code}:${error.reason}`;
    return {
      command: command.name,
      outcome: { outcome: error.code === 'forbidden' ? 'refused' : 'failed', code },
    };
  }
}

/** Answers the newest question of a conversation, step by step. */
export async function answer(
  c: Deps,
  step: { run: <T>(name: string, work: () => Promise<T>) => Promise<unknown> },
  studioId: string,
  conversationId: string,
): Promise<'answered' | 'paused' | 'stopped'> {
  const run = <T>(name: string, work: () => Promise<T>) => step.run(name, work) as Promise<T>;
  const start = await run('read the conversation', async () => {
    const turn = await readTurn(c, studioId, conversationId);
    if (turn.state !== 'working') return null;
    if (turn.role === null) {
      // The person is no longer a member of the studio: nothing is done in their name.
      await keep(c, studioId, conversationId, {
        message: notice('failed'),
        state: 'failed',
        failure: 'not_a_member',
      });
      return null;
    }
    // The tools are those of the person's role when the conversation began, kept as sent.
    const tools = turn.tools ?? JSON.stringify(toolsFor(allCommands, turn.role));
    if (turn.tools === null) await keep(c, studioId, conversationId, { tools });
    return {
      tools,
      userId: turn.userId,
      role: turn.role,
      promptVersion: turn.promptVersion,
      turns: turnsOf(turn.messages),
    };
  });
  if (start === null) return 'stopped';

  const tools = JSON.parse(start.tools) as ChatTool[];
  const offered = new Set(tools.map((tool) => tool.name));
  const actor: AssistantActor = {
    kind: 'assistant',
    door: 'assistant',
    studioId,
    userId: start.userId,
    role: start.role,
  };
  const turns = [...start.turns];

  for (let n = 1; n <= STEPS_PER_ANSWER; n += 1) {
    const step = await run(`think ${String(n)}`, async () => {
      const answered = await c.ai.chat('assistant.chat', {
        studioId,
        payer: 'platform',
        promptVersion: start.promptVersion,
        tools,
        turns,
      });
      if (answered.status === 'over_budget') {
        await keep(c, studioId, conversationId, {
          message: notice('allowance_used'),
          state: 'paused',
          failure: 'allowance_used',
        });
        return null;
      }
      if (answered.status !== 'ok') {
        await keep(c, studioId, conversationId, {
          message: notice(answered.status === 'refused' ? 'refused' : 'cut_off'),
          state: 'idle',
          failure: null,
        });
        return null;
      }
      const { blocks, content, model, stop } = answered.answer;
      await keep(c, studioId, conversationId, {
        message: {
          kind: 'answer',
          blocks: blocks.map((block): RecordBlock =>
            block.type === 'text'
              ? block
              : {
                  type: 'tool_use',
                  id: block.id,
                  command: commandOfTool(block.name) ?? block.name,
                  input: block.input,
                },
          ),
          providerContent: content,
          model,
        },
        ...(stop === 'end' ? { state: 'idle' as const, failure: null } : {}),
      });
      return { stop, blocks, content };
    });
    if (step === null) return 'paused';
    turns.push({ role: 'answer', content: step.content, blocks: step.blocks });
    if (step.stop === 'end') return 'answered';

    const results = await run(`act ${String(n)}`, async () => {
      const calls = step.blocks.flatMap((block) => (block.type === 'tool_use' ? [block] : []));
      const kept: RecordBlock[] = [];
      for (const call of calls) {
        const { command, outcome } = await runTool(c, actor, offered, call);
        kept.push({
          type: 'tool_result',
          toolUseId: call.id,
          command,
          outcome: outcome.outcome,
          proposalId: outcome.outcome === 'proposed' ? outcome.proposalId : null,
          code: outcome.outcome === 'refused' || outcome.outcome === 'failed' ? outcome.code : null,
          content: resultForModel(command, outcome),
        });
      }
      await keep(c, studioId, conversationId, {
        message: { kind: 'results', blocks: kept, providerContent: null, model: null },
      });
      return kept;
    });
    turns.push(
      ...turnsOf([
        { id: '', kind: 'results', blocks: results, providerContent: null, model: null },
      ]),
    );
  }

  await run('stop', () =>
    keep(c, studioId, conversationId, {
      message: notice('too_many_steps'),
      state: 'idle',
      failure: null,
    }),
  );
  return 'stopped';
}

/**
 * After the last retry: the commands the model called and never got results for
 * are answered as not run, so the conversation can go on, and the person is told.
 */
export async function giveUp(c: Deps, studioId: string, conversationId: string): Promise<void> {
  const turn = await readTurn(c, studioId, conversationId);
  if (turn.state !== 'working') return;
  const last = turn.messages.at(-1);
  if (last?.kind === 'answer') {
    const dangling = last.blocks.flatMap((block) => (block.type === 'tool_use' ? [block] : []));
    if (dangling.length > 0) {
      await keep(c, studioId, conversationId, {
        message: {
          kind: 'results',
          blocks: dangling.map((call) => ({
            type: 'tool_result' as const,
            toolUseId: call.id,
            command: call.command,
            outcome: 'failed' as const,
            proposalId: null,
            code: 'not_run',
            content: resultForModel(call.command, { outcome: 'failed', code: 'not_run' }),
          })),
          providerContent: null,
          model: null,
        },
      });
    }
  }
  await keep(c, studioId, conversationId, {
    message: notice('failed'),
    state: 'failed',
    failure: 'answer_failed',
  });
}

export const assistantReply = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'assistant.reply',
      name: 'Answer a question asked of the assistant',
      triggers: [{ event: 'assistant/question.asked' }],
      // A step that fails is tried again by itself; a model call is not free, so twice.
      retries: 2,
      idempotency: 'event.data.messageId',
      // One answer per conversation at a time, and a few per studio.
      concurrency: [
        { key: 'event.data.conversationId', limit: 1 },
        { key: 'event.data.studioId', limit: 3 },
      ],
      onFailure: ({ event }) => {
        const data = parseEvent('assistant/question.asked', event.data.event.data);
        return giveUp(c, data.studioId, data.conversationId);
      },
    },
    ({ event, step }) => {
      const data = parseEvent('assistant/question.asked', event.data);
      return answer(c, step, data.studioId, data.conversationId);
    },
  );
