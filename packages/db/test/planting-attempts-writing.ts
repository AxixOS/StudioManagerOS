/** The planting attempts of AI writing (ADR 0061): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';

export const writingPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  writing_drafts: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.writingDrafts).values({
        studioId: B,
        pageId: PLANTED,
        kind: 'section',
        brief: 'planted',
        requestedBy: PLANTED,
      }),
    ),
  writing_versions: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.writingVersions).values({ studioId: B, draftId: PLANTED, number: 1 }),
    ),
});
