import { createHash } from 'node:crypto';
import { commands, parseEvent } from '@studio/core';
import { remindsBefore } from '@studio/core/questionnaires';
import { ContractDocument, DOCUMENT_CSS, type ContractFacts } from '@studio/documents';
import { renderContractExecutedEmail } from '@studio/email';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Container } from '../../container.ts';
import { asJobs, runAsJobs } from '../payments/account.ts';

/**
 * Contracts and questionnaires in the jobs app (ADR 0058). An executed
 * contract is drawn by the one component, printed, stored under a key made
 * from ids and kept once with its SHA-256; the client gets that same file
 * under the send a person approved. Once an hour a sweep closes the contracts
 * nobody signed in time and reminds, once, the clients who have not answered.
 */
type Deps = Pick<Container, 'kernel' | 'storage' | 'printPdf' | 'transport' | 'sender'>;

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (character) => `&#${String(character.charCodeAt(0))};`);

/** The whole page Chromium prints: the contract and its stylesheet, nothing loaded from elsewhere. */
export function contractHtml(facts: ContractFacts): string {
  const body = renderToStaticMarkup(createElement(ContractDocument, { contract: facts }));
  return `<!doctype html><html lang="${facts.locale}"><head><meta charset="utf-8"><title>${escape(facts.title)}</title><style>${DOCUMENT_CSS} html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export async function executeContract(
  c: Deps,
  studioId: string,
  contractId: string,
): Promise<{ outcome: 'sent' | 'kept'; sha256: string }> {
  const jobs = asJobs(studioId);
  const letter = await runAsJobs(c.kernel.run(commands.contract.letter, { contractId }, jobs));
  let pdf: Buffer;
  if (letter.file === null) {
    pdf = await c.printPdf(
      contractHtml({
        locale: letter.locale,
        title: letter.title,
        studioName: letter.studioName,
        blocks: letter.blocks,
        contentHash: letter.contentHash,
        timeZone: letter.timeZone,
        sentAt: letter.sentAt,
        executedAt: letter.executedAt,
        signatures: letter.signatures,
      }),
    );
    await c.storage.put({
      bucket: 'originals',
      key: letter.storageKey,
      body: pdf,
      contentType: 'application/pdf',
    });
    await runAsJobs(
      c.kernel.run(
        commands.contract.recordFile,
        { contractId, sha256: sha256(pdf), sizeBytes: pdf.byteLength },
        jobs,
      ),
    );
  } else {
    // Made by an earlier try: the client gets the very file that is kept, or nothing.
    const kept = await c.storage.get('originals', letter.storageKey);
    if (kept === undefined || sha256(kept) !== letter.file.sha256) {
      throw new Error('The kept PDF of an executed contract is missing or not the one recorded.');
    }
    pdf = kept;
  }
  const hash = sha256(pdf);
  if (letter.sendApprovalId === null || letter.client.email === null) {
    return { outcome: 'kept', sha256: hash };
  }
  const rendered = await renderContractExecutedEmail({
    locale: letter.locale,
    studioName: letter.studioName,
    clientName: letter.client.name,
    title: letter.title,
    contentHash: letter.contentHash,
  });
  await c.transport.send({
    template: 'contract-executed',
    studioId,
    to: letter.client.email,
    from: c.sender,
    ...rendered,
    attachments: [
      {
        filename: `${letter.locale === 'de' ? 'Vertrag' : 'Contract'}-${contractId.slice(-8)}.pdf`,
        contentType: 'application/pdf',
        content: pdf,
      },
    ],
    idempotencyKey: `contract:${contractId}:executed:${letter.sendApprovalId}`,
  });
  return { outcome: 'sent', sha256: hash };
}

/** Both parties signed: print, keep and send the executed contract. */
export const contractExecute = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'contract.execute',
      name: 'Print, keep and send an executed contract',
      triggers: [{ event: 'contract/executed' }],
      retries: 4,
      idempotency: 'event.data.contractId',
      // Chromium is heavy: a few at a time.
      concurrency: [{ limit: 3 }],
    },
    async ({ event, step }) => {
      const { studioId, contractId } = parseEvent('contract/executed', event.data);
      return step.run('print, keep and send the contract', () =>
        executeContract(c, studioId, contractId),
      );
    },
  );

export async function sweepPaperwork(
  c: Pick<Container, 'kernel' | 'db'>,
  now: Date = new Date(),
): Promise<{ closed: number; reminded: number; failed: number }> {
  const totals = { closed: 0, reminded: 0, failed: 0 };
  const scopes = await c.db.paperworkDueScopes({ now, remindsBefore: remindsBefore(now) });
  for (const studioId of scopes) {
    try {
      const jobs = asJobs(studioId);
      totals.closed += (await runAsJobs(c.kernel.run(commands.contract.closeDue, {}, jobs))).closed;
      totals.reminded += (
        await runAsJobs(c.kernel.run(commands.questionnaire.remindDue, {}, jobs))
      ).reminded;
    } catch {
      // One studio's trouble does not hold up the others; the next sweep tries again.
      totals.failed += 1;
    }
  }
  return totals;
}

/** Once an hour: close what nobody signed in time, and remind who has not answered. */
export const paperworkSweep = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'paperwork.sweep',
      name: 'Close unsigned contracts and remind unanswered questionnaires',
      triggers: [{ cron: '17 * * * *' }],
      retries: 2,
      concurrency: { limit: 1 },
    },
    async () => sweepPaperwork(c),
  );
