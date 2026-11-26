/**
 * What a model is, as far as this package needs to know one. Two things fit
 * it: Claude (`models/anthropic.ts`) and the stand-in (`models/stand-in.ts`).
 */
import type { z } from 'zod';

export type Effort = 'low' | 'medium' | 'high';

export interface ModelRequest {
  /** The named purpose, for the provider's own records. */
  purpose: string;
  /** The model the purpose asks for, e.g. `claude-opus-5-5`. */
  model: string;
  effort: Effort;
  maxOutputTokens: number;
  /** The shared, frozen part of the instructions, or `null` for a purpose that does not use it. */
  brief: string | null;
  instructions: string;
  /** The input, as the one message of the conversation. */
  message: string;
  /** Pictures that go in front of the message. Empty for a purpose that reads text only. */
  pictures: readonly ModelPicture[];
  /** The shape the answer must have. */
  schema: z.ZodType;
  /** What the stand-in answers. Never sent anywhere. */
  standIn: () => unknown;
}

/** A picture a model is shown: its format and its bytes, base64-encoded. */
export interface ModelPicture {
  mediaType: 'image/webp' | 'image/jpeg' | 'image/png';
  base64: string;
}

export interface TokenCount {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ModelAnswer {
  /** The model that answered. */
  model: string;
  /** `end`: it finished. `refusal`: it declined. `max_tokens`: it was cut off. */
  stop: 'end' | 'refusal' | 'max_tokens';
  /** The answer as data, or `null` if there is none that can be read. Not yet held against the schema. */
  output: unknown;
  tokens: TokenCount;
}

export interface Model extends ChatModel {
  complete(request: ModelRequest): Promise<ModelAnswer>;
}

// ── A conversation with tools (ADR 0056) ──────────────────────────────────────

/** A tool the model may call: a command of the registry, by its tool name. */
export interface ChatTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** What the model writes that this package reads: words, and the tools it calls. */
export type ChatBlock =
  { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };

/**
 * One turn of a conversation, as every model is given it. An answer is sent
 * back exactly as the model wrote it (`content`), thinking included, so that
 * its reasoning stays valid; nothing earlier is ever changed.
 */
export type ChatTurn =
  | { role: 'question'; text: string }
  | { role: 'answer'; content: string; blocks: readonly ChatBlock[] }
  | {
      role: 'results';
      results: readonly { toolUseId: string; content: string; isError: boolean }[];
    };

export interface ChatRequest {
  purpose: string;
  model: string;
  effort: Effort;
  maxOutputTokens: number;
  /** The system prompt: the same for the whole life of a conversation. */
  instructions: string;
  /** The tools, as the conversation was started with them. */
  tools: readonly ChatTool[];
  turns: readonly ChatTurn[];
  /** What the stand-in answers. Never sent anywhere. */
  standIn: () => readonly ChatBlock[];
}

export interface ChatAnswer {
  model: string;
  /** `end`: it answered. `tool_use`: it waits for the results of what it called. */
  stop: 'end' | 'tool_use' | 'refusal' | 'max_tokens';
  blocks: readonly ChatBlock[];
  /** The answer exactly as the model wrote it, to be kept and sent back unchanged. */
  content: string;
  tokens: TokenCount;
}

export interface ChatModel {
  converse(request: ChatRequest): Promise<ChatAnswer>;
}
