/**
 * The one way to call a model (ADR 0015):
 *
 *   ai.run('onboarding.extract-services', { studioId, payer: 'platform', input })
 *
 * Every call names its purpose and who pays. Before a platform-paid call the
 * studio's budget is asked; after every call, whatever became of it, the
 * ledger is told what it used and what it cost. The answer is held against
 * the purpose's schema: one that does not fit is asked for once more and then
 * reported as it is, never patched up.
 *
 * What comes back is a status, not an exception, for everything that is an
 * answer of a kind: the model declined, was cut off, did not keep to the
 * shape, or the budget is used up. Only a failure of ours or the provider's
 * (the network, an outage) throws, so that the job around it tries again.
 */
import { COPY_BRIEF } from './brief.ts';
import type {
  ChatBlock,
  ChatTool,
  ChatTurn,
  Model,
  ModelAnswer,
  ModelPicture,
  TokenCount,
} from './model.ts';
import { costMicroUsd } from './pricing.ts';
import {
  CHAT_PURPOSES,
  type ChatPurposeName,
  PURPOSES,
  type InputOf,
  type OutputOf,
  type Payer,
  type PurposeName,
} from './purposes/index.ts';

export type CallOutcome = 'ok' | 'refused' | 'invalid' | 'max_tokens' | 'error';

/** One call, as the ledger keeps it. */
export interface UsageEntry {
  purpose: string;
  payer: Payer;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  outcome: CallOutcome;
}

/** Where calls are counted and paid for. The jobs app provides it, through the command layer. */
export interface Ledger {
  /**
   * Whether the platform's budget for this purpose and studio has anything left:
   * the assistant's monthly allowance, or the budget of everything else (ADR 0056).
   */
  budgetLeft(studioId: string, purpose: string): Promise<boolean>;
  /** Records one call. Called for every call, whatever became of it. */
  record(studioId: string, usage: UsageEntry): Promise<void>;
}

export type RunResult<Output> =
  /** `model`: which model answered, as the provider names it (the stand-in calls itself so). */
  | { status: 'ok'; output: Output; model: string }
  /** The model declined to answer. */
  | { status: 'refused' }
  /** Twice, the answer did not have the shape that was asked for. */
  | { status: 'invalid' }
  /** The answer was cut off at the purpose's limit. */
  | { status: 'max_tokens' }
  /** The platform's budget for this studio is used up. No model was called. */
  | { status: 'over_budget' };

export interface RunRequest<Name extends PurposeName> {
  studioId: string;
  payer: Payer;
  input: InputOf<Name>;
}

export interface ChatRunRequest {
  studioId: string;
  payer: Payer;
  /** The edition of the system prompt the conversation started with. */
  promptVersion: number;
  tools: readonly ChatTool[];
  turns: readonly ChatTurn[];
}

export type ChatResult =
  | {
      status: 'ok';
      answer: {
        model: string;
        /** `tool_use`: the model waits for the results of the commands it called. */
        stop: 'end' | 'tool_use';
        blocks: readonly ChatBlock[];
        /** The answer exactly as the model wrote it, to keep and send back unchanged. */
        content: string;
      };
    }
  | { status: 'refused' }
  | { status: 'max_tokens' }
  | { status: 'over_budget' };

export interface Ai {
  run<Name extends PurposeName>(
    purpose: Name,
    request: RunRequest<Name>,
  ): Promise<RunResult<OutputOf<Name>>>;
  /** One step of a conversation: the model answers, or calls commands and waits (ADR 0056). */
  chat(purpose: ChatPurposeName, request: ChatRunRequest): Promise<ChatResult>;
}

export interface AiOptions {
  model: Model;
  ledger: Ledger;
  /** The clock, in milliseconds. For tests. */
  now?: () => number;
}

const NO_TOKENS: TokenCount = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const ATTEMPTS = 2;

export function createAi({ model, ledger, now = Date.now }: AiOptions): Ai {
  return {
    async run(name, request) {
      // One implementation for every purpose: inside, a purpose is its general shape.
      const purpose = PURPOSES[name];
      if (!purpose.payers.includes(request.payer)) {
        throw new Error(`"${purpose.name}" cannot be paid for by "${request.payer}".`);
      }
      const input = purpose.input.parse(request.input);
      if (
        request.payer === 'platform' &&
        !(await ledger.budgetLeft(request.studioId, purpose.name))
      ) {
        return { status: 'over_budget' };
      }

      const record = async (
        outcome: CallOutcome,
        startedAt: number,
        answer?: ModelAnswer,
      ): Promise<void> => {
        const tokens = answer?.tokens ?? NO_TOKENS;
        const answeredBy = answer?.model ?? purpose.model;
        await ledger.record(request.studioId, {
          purpose: purpose.name,
          payer: request.payer,
          model: answeredBy,
          inputTokens: tokens.input,
          outputTokens: tokens.output,
          cacheReadTokens: tokens.cacheRead,
          cacheWriteTokens: tokens.cacheWrite,
          costMicroUsd: costMicroUsd(answeredBy, tokens),
          latencyMs: Math.max(0, Math.round(now() - startedAt)),
          outcome,
        });
      };

      for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        const startedAt = now();
        let answer: ModelAnswer;
        try {
          answer = await model.complete({
            purpose: purpose.name,
            model: purpose.model,
            effort: purpose.effort,
            maxOutputTokens: purpose.maxOutputTokens,
            brief: purpose.usesBrief ? COPY_BRIEF : null,
            instructions: purpose.instructions,
            message: (purpose.message as (value: unknown) => string)(input),
            pictures:
              (purpose.pictures as ((value: unknown) => readonly ModelPicture[]) | undefined)?.(
                input,
              ) ?? [],
            schema: purpose.output,
            standIn: () => (purpose.standIn as (value: unknown) => unknown)(input),
          });
        } catch (error) {
          await record('error', startedAt);
          throw error;
        }
        if (answer.stop === 'refusal') {
          await record('refused', startedAt, answer);
          return { status: 'refused' };
        }
        if (answer.stop === 'max_tokens') {
          await record('max_tokens', startedAt, answer);
          return { status: 'max_tokens' };
        }
        const parsed = purpose.output.safeParse(answer.output);
        if (parsed.success) {
          await record('ok', startedAt, answer);
          return {
            status: 'ok',
            output: parsed.data as OutputOf<typeof name>,
            model: answer.model,
          };
        }
        // Not the shape that was asked for. It is paid for and written down; then one more try.
        await record('invalid', startedAt, answer);
      }
      return { status: 'invalid' };
    },

    async chat(name, request) {
      const purpose = CHAT_PURPOSES[name];
      if (!purpose.payers.includes(request.payer)) {
        throw new Error(`"${purpose.name}" cannot be paid for by "${request.payer}".`);
      }
      const instructions = purpose.prompts[request.promptVersion];
      if (instructions === undefined) {
        throw new Error(
          `"${purpose.name}" has no prompt edition ${String(request.promptVersion)}.`,
        );
      }
      if (
        request.payer === 'platform' &&
        !(await ledger.budgetLeft(request.studioId, purpose.name))
      ) {
        return { status: 'over_budget' };
      }
      const startedAt = now();
      const record = async (outcome: CallOutcome, tokens: TokenCount, model: string) => {
        await ledger.record(request.studioId, {
          purpose: purpose.name,
          payer: request.payer,
          model,
          inputTokens: tokens.input,
          outputTokens: tokens.output,
          cacheReadTokens: tokens.cacheRead,
          cacheWriteTokens: tokens.cacheWrite,
          costMicroUsd: costMicroUsd(model, tokens),
          latencyMs: Math.max(0, Math.round(now() - startedAt)),
          outcome,
        });
      };
      let answer;
      try {
        answer = await model.converse({
          purpose: purpose.name,
          model: purpose.model,
          effort: purpose.effort,
          maxOutputTokens: purpose.maxOutputTokens,
          instructions,
          tools: request.tools,
          turns: request.turns,
          standIn: () => purpose.standIn(request.turns, request.tools),
        });
      } catch (error) {
        await record('error', NO_TOKENS, purpose.model);
        throw error;
      }
      if (answer.stop === 'refusal') {
        await record('refused', answer.tokens, answer.model);
        return { status: 'refused' };
      }
      if (answer.stop === 'max_tokens') {
        await record('max_tokens', answer.tokens, answer.model);
        return { status: 'max_tokens' };
      }
      await record('ok', answer.tokens, answer.model);
      return {
        status: 'ok',
        answer: {
          model: answer.model,
          stop: answer.stop,
          blocks: answer.blocks,
          content: answer.content,
        },
      };
    },
  };
}
