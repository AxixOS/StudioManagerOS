/**
 * The only door to a model (ADR 0015). Nothing outside this package imports a
 * model SDK, and nothing calls a model without a named purpose and a payer.
 *
 * The Claude adapter is its own entry (`@studio/ai/anthropic`), so that code
 * which only needs the stand-in or the types never loads the SDK.
 */
export { BRIEF_VERSION, COPY_BRIEF } from './brief.ts';
export type {
  ChatAnswer,
  ChatBlock,
  ChatModel,
  ChatRequest,
  ChatTool,
  ChatTurn,
  Effort,
  Model,
  ModelAnswer,
  ModelPicture,
  ModelRequest,
  TokenCount,
} from './model.ts';
export { STAND_IN, standInModel } from './models/stand-in.ts';
export { STAND_IN_DESCRIPTION } from './purposes/describe-photograph/stand-in.ts';
export { costMicroUsd, PRICED_MODELS } from './pricing.ts';
export {
  CHAT_PURPOSES,
  type ChatPurpose,
  type ChatPurposeName,
  PURPOSE_NAMES,
  PURPOSES,
  type InputOf,
  type OutputOf,
  type Payer,
  type Purpose,
  type PurposeName,
} from './purposes/index.ts';
export {
  createAi,
  type Ai,
  type AiOptions,
  type CallOutcome,
  type ChatResult,
  type ChatRunRequest,
  type Ledger,
  type RunRequest,
  type RunResult,
  type UsageEntry,
} from './run.ts';
export { tellsToEmailEveryClient } from './purposes/assistant-chat/stand-in.ts';
