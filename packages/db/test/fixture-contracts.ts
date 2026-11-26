/**
 * The contract and questionnaire rows of a fixture studio (ADR 0058): a
 * template, a contract signed by both parties with its PDF, a draft, a sent
 * contract nobody signed in time, and a questionnaire with a request that was
 * answered and one that closes in two days.
 */
import { randomBytes } from 'node:crypto';
import { queries, type StudioTx } from '../src/index.ts';

export async function fixtureContracts(
  tx: StudioTx,
  f: { studioId: string; slug: string; clientId: string; ownerId: string; now: Date },
): Promise<void> {
  const viewer = await queries.portal.ensureViewer(tx, {
    studioId: f.studioId,
    email: `client@${f.slug}.example`,
    emailKey: `client@${f.slug}.example`,
    clientId: f.clientId,
  });
  const template = await queries.contracts.insertTemplate(tx, {
    studioId: f.studioId,
    name: `Fixture contract of ${f.slug}`,
    locale: 'en',
    body: '# Contract\n\n[Client Name] pays [Total Fee].',
  });
  const hash = 'f'.repeat(64);
  const contract = await queries.contracts.insertContract(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    templateId: template.id,
    ref: randomBytes(16).toString('hex'),
    title: 'Contract',
    locale: 'en',
    body: template.body,
    values: { 'total-fee': '€180.00' },
  });
  await queries.contracts.updateContract(
    tx,
    contract.id,
    {
      status: 'executed',
      blocks: [{ kind: 'paragraph', text: `Client of ${f.slug} pays €180.00.` }],
      contentHash: hash,
      sentAt: f.now,
      openUntil: new Date(f.now.getTime() + 30 * 86_400_000),
      executedAt: f.now,
    },
    f.now,
  );
  for (const party of ['client', 'studio'] as const) {
    await queries.contracts.insertSignature(tx, {
      studioId: f.studioId,
      contractId: contract.id,
      party,
      signerName: party === 'client' ? `Client of ${f.slug}` : `Owner of ${f.slug}`,
      ...(party === 'client' ? { viewerId: viewer.id } : { userId: f.ownerId }),
      method: 'typed',
      mark: party === 'client' ? `Client of ${f.slug}` : `Owner of ${f.slug}`,
      consent: 'I have read this contract and sign it electronically.',
      contentHash: hash,
      ipAddress: '192.0.2.1',
      userAgent: 'fixture',
    });
  }
  await queries.contracts.insertContractFile(tx, {
    studioId: f.studioId,
    contractId: contract.id,
    storageKey: `contracts/${f.studioId}/${contract.id}.pdf`,
    sha256: 'e'.repeat(64),
    sizeBytes: 2048,
  });
  await queries.contracts.insertContract(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    ref: randomBytes(16).toString('hex'),
    title: 'Draft contract',
    locale: 'en',
    body: '[Client Name]',
  });

  const late = await queries.contracts.insertContract(tx, {
    studioId: f.studioId,
    clientId: f.clientId,
    ref: randomBytes(16).toString('hex'),
    title: 'Contract nobody signed',
    locale: 'en',
    body: 'Signed by nobody.',
  });
  await queries.contracts.updateContract(
    tx,
    late.id,
    {
      status: 'sent',
      blocks: [{ kind: 'paragraph', text: 'Signed by nobody.' }],
      contentHash: 'd'.repeat(64),
      sentAt: new Date(f.now.getTime() - 31 * 86_400_000),
      openUntil: new Date(f.now.getTime() - 86_400_000),
    },
    f.now,
  );

  const questions = [
    {
      key: 'fixture1',
      kind: 'short' as const,
      label: 'Who?',
      help: '',
      required: true,
      options: [],
    },
  ];
  const questionnaire = await queries.questionnaires.insertQuestionnaire(tx, {
    studioId: f.studioId,
    title: `Fixture questionnaire of ${f.slug}`,
    questions,
  });
  const request = await queries.questionnaires.insertRequest(tx, {
    studioId: f.studioId,
    questionnaireId: questionnaire.id,
    clientId: f.clientId,
    ref: randomBytes(16).toString('hex'),
    title: questionnaire.title,
    intro: '',
    questions,
    sendApprovalId: f.ownerId,
    openUntil: new Date(f.now.getTime() + 14 * 86_400_000),
  });
  await queries.questionnaires.keepAnswers(
    tx,
    request.id,
    { fixture1: `Client of ${f.slug}` },
    f.now,
  );
  await queries.questionnaires.insertRequest(tx, {
    studioId: f.studioId,
    questionnaireId: questionnaire.id,
    clientId: f.clientId,
    ref: randomBytes(16).toString('hex'),
    title: questionnaire.title,
    intro: '',
    questions,
    sendApprovalId: f.ownerId,
    openUntil: new Date(f.now.getTime() + 2 * 86_400_000),
  });
}
