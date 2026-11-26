/**
 * The AI writing rows of a fixture studio (ADR 0061): a draft for its page,
 * with one version written and applied, and a second one still being written.
 */
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureWriting(
  tx: StudioTx,
  f: { studioId: string; pageId: string; ownerId: string; now: Date },
): Promise<void> {
  const draft = await queries.writing.insertDraft(tx, {
    studioId: f.studioId,
    pageId: f.pageId,
    kind: 'section',
    brief: 'A section about the light',
    sourcePageId: null,
    after: null,
    requestedBy: f.ownerId,
  });
  const first = await queries.writing.insertNextVersion(tx, f.studioId, draft.id);
  await queries.writing.keepInput(tx, first.id, { brief: 'A section about the light' });
  const written = {
    blocks: [{ type: 'rich-text', body: { type: 'doc', content: [] } }],
    fields: {},
  };
  await queries.writing.settleVersion(
    tx,
    first.id,
    { status: 'ready', written, model: 'stand-in' },
    f.now,
  );
  await queries.writing.markApplied(
    tx,
    draft.id,
    first.number,
    { blocks: [{ id: 'rich-text-2', block: written.blocks[0] }], fields: {} },
    f.now,
  );
  await queries.writing.insertNextVersion(tx, f.studioId, draft.id);
}
