/** The assistant's commands (ADR 0056), grouped as the registry names them. */
import { assistantAsk } from './ask.ts';
import { assistantRecord, assistantTurn } from './jobs.ts';
import { assistantConversation, assistantConversations } from './read.ts';

export const ASSISTANT_COMMANDS = {
  assistant: {
    ask: assistantAsk,
    conversations: assistantConversations,
    conversation: assistantConversation,
    turn: assistantTurn,
    record: assistantRecord,
  },
};
