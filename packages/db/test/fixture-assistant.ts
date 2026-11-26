/**
 * The assistant's rows of a fixture studio (ADR 0056): the owner's
 * conversation with a question, an answer that called a command, its result,
 * and the closing answer.
 */
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureAssistant(
  tx: StudioTx,
  f: { studioId: string; ownerId: string; now: Date },
): Promise<void> {
  const conversation = await queries.assistant.insertConversation(tx, {
    studioId: f.studioId,
    userId: f.ownerId,
    title: 'How many new enquiries this week?',
    promptVersion: 1,
  });
  const say = (
    kind: 'question' | 'answer' | 'results',
    blocks: Parameters<typeof queries.assistant.appendMessage>[1]['blocks'],
  ) =>
    queries.assistant.appendMessage(tx, {
      studioId: f.studioId,
      conversationId: conversation.id,
      kind,
      blocks,
      ...(kind === 'answer' ? { providerContent: JSON.stringify(blocks), model: 'stand-in' } : {}),
    });
  await say('question', [{ type: 'text', text: 'How many new enquiries this week?' }]);
  await say('answer', [
    { type: 'tool_use', id: 'call-1', command: 'lead.list', input: { view: 'new' } },
  ]);
  await say('results', [
    {
      type: 'tool_result',
      toolUseId: 'call-1',
      command: 'lead.list',
      outcome: 'done',
      proposalId: null,
      code: null,
      content: '{"leads":[]}',
    },
  ]);
  await say('answer', [{ type: 'text', text: 'There are no new enquiries this week.' }]);
  await queries.assistant.setConversation(
    tx,
    conversation.id,
    { tools: '[]', state: 'idle', questions: 1 },
    f.now,
  );
}

/** The MCP servers' calls of a fixture studio (ADR 0057): one of each server. */
export async function fixtureMcpCalls(
  tx: StudioTx,
  f: { studioId: string; ownerId: string; now: Date },
): Promise<void> {
  await queries.mcp.insertCall(tx, {
    studioId: f.studioId,
    server: 'studio',
    caller: 'token-fixture',
    userId: f.ownerId,
    clientId: 'client-fixture',
    tool: 'lead_list',
    outcome: 'done',
    now: f.now,
  });
  await queries.mcp.insertCall(tx, {
    studioId: f.studioId,
    server: 'public',
    caller: 'sender-fixture',
    userId: null,
    clientId: null,
    tool: 'booking_availability',
    outcome: 'done',
    now: f.now,
  });
}
