/** The planting attempts of the contract and questionnaire tables (ADR 0058): each must be refused by row-level security. */
import { schema, type Database } from '../src/index.ts';

const PLANTED = '01890000-0000-7000-8000-000000000001';
const HASH = 'a'.repeat(64);

export const contractPlantings = (
  db: Database,
  A: string,
  B: string,
): Record<string, () => Promise<unknown>> => ({
  contract_templates: () =>
    db.withStudio(A, (tx) =>
      tx
        .insert(schema.contractTemplates)
        .values({ studioId: B, name: 'planted', locale: 'en', body: 'planted' }),
    ),
  contracts: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.contracts).values({
        studioId: B,
        clientId: PLANTED,
        ref: 'b'.repeat(32),
        title: 'planted',
        locale: 'en',
        body: 'planted',
      }),
    ),
  contract_signatures: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.contractSignatures).values({
        studioId: B,
        contractId: PLANTED,
        party: 'client',
        signerName: 'planted',
        viewerId: PLANTED,
        method: 'typed',
        mark: 'planted',
        consent: 'planted',
        contentHash: HASH,
      }),
    ),
  contract_files: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.contractFiles).values({
        studioId: B,
        contractId: PLANTED,
        storageKey: 'planted',
        sha256: HASH,
        sizeBytes: 1,
      }),
    ),
  questionnaires: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.questionnaires).values({ studioId: B, title: 'planted' }),
    ),
  questionnaire_requests: () =>
    db.withStudio(A, (tx) =>
      tx.insert(schema.questionnaireRequests).values({
        studioId: B,
        questionnaireId: PLANTED,
        clientId: PLANTED,
        ref: 'c'.repeat(32),
        title: 'planted',
        intro: '',
        questions: [],
        sendApprovalId: PLANTED,
        openUntil: new Date(),
      }),
    ),
});
