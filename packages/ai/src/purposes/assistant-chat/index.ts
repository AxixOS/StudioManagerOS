/**
 * The assistant in the admin (ADR 0021, ADR 0056): a conversation over the
 * studio's commands. It reads client data, which Matt approved on 24 Nov 2026
 * under Anthropic's data-processing agreement (plan decision 18), and it is
 * paid from the platform's monthly allowance per studio (plan decision 16).
 */
import { ASSISTANT_PROMPT_VERSION } from '@studio/core/assistant';
import { defineChatPurpose } from '../chat-purpose.ts';
import { ASSISTANT_PROMPT_V1 } from './prompt.v1.ts';
import { assistantStandIn } from './stand-in.ts';

export const assistantChat = defineChatPurpose({
  name: 'assistant.chat',
  payers: ['platform'],
  personalData: { approvedBy: 'Matt', on: '2026-11-24', decision: 'plan decision 18' },
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxOutputTokens: 4_000,
  prompts: { 1: ASSISTANT_PROMPT_V1 },
  standIn: assistantStandIn,
});

// A new conversation starts with the newest edition; there must be one.
if (assistantChat.prompts[ASSISTANT_PROMPT_VERSION] === undefined) {
  throw new Error(`The assistant has no prompt for edition ${String(ASSISTANT_PROMPT_VERSION)}.`);
}
