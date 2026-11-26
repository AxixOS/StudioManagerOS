/** The planting attempts of the assistant's tables (ADR 0056): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const assistantPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  assistant_conversations: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.assistantConversations).values({
        studioId: B,
        userId: PLANTED,
        title: 'planted',
        promptVersion: 1,
      }),
    ),
  assistant_messages: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.assistantMessages).values({
        studioId: B,
        conversationId: PLANTED,
        seq: 0,
        kind: 'question',
        blocks: [{ type: 'text', text: 'planted' }],
      }),
    ),
});
