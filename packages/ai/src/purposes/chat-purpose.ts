/**
 * A chat purpose (ADR 0056): a conversation with the studio's commands as
 * tools, rather than one message in and one shape out. It names its payers
 * and its approval for personal data like every purpose, and keeps one
 * system prompt per edition: a conversation is answered with the edition it
 * started with for its whole life.
 */
import type { ChatBlock, ChatTool, ChatTurn, Effort } from '../model.ts';
import type { Payer } from './purpose.ts';

export interface ChatPurpose {
  name: string;
  payers: readonly Payer[];
  personalData: false | { approvedBy: 'Matt'; on: string; decision: string };
  model: string;
  effort: Effort;
  maxOutputTokens: number;
  /** Every edition of the system prompt, by number. An edition is never changed or removed. */
  prompts: Readonly<Record<number, string>>;
  /** What the stand-in answers: fixed scripts, no model. */
  standIn: (turns: readonly ChatTurn[], tools: readonly ChatTool[]) => ChatBlock[];
}

export const defineChatPurpose = (purpose: ChatPurpose): ChatPurpose => Object.freeze(purpose);
