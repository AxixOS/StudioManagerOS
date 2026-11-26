import { createHash } from 'node:crypto';
import { commands, parseEvent } from '@studio/core';
import type { DocumentSnapshot } from '@studio/core/invoicing';
import type { SystemActor } from '@studio/core/kernel';
import { DOCUMENT_CSS, StudioDocument } from '@studio/documents';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Container } from '../../container.ts';

/**
 * The PDF of an issued document, made once and kept (ADR 0010). The same
 * component the admin shows is drawn to plain HTML with the same stylesheet,
 * printed to A4 by Chromium, stored in the private bucket under a key made
 * from ids, and recorded with its SHA-256: what the client received is
 * provably what is kept.
 */
type Deps = Pick<Container, 'kernel' | 'storage' | 'printPdf'>;

const asJobs = (studioId: string): SystemActor => ({
  kind: 'system',
  door: 'system',
  source: 'jobs',
  studioId,
});

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (character) => `&#${String(character.charCodeAt(0))};`);

/** The whole page Chromium prints: the document and its stylesheet, nothing loaded from elsewhere. */
export function documentHtml(snapshot: DocumentSnapshot): string {
  const body = renderToStaticMarkup(createElement(StudioDocument, { snapshot }));
  const title = escape(snapshot.number ?? snapshot.kind);
  return `<!doctype html><html lang="${snapshot.locale}"><head><meta charset="utf-8"><title>${title}</title><style>${DOCUMENT_CSS} html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`;
}

export async function archiveDocument(
  c: Deps,
  studioId: string,
  documentId: string,
): Promise<{ outcome: 'archived' | 'already'; sha256?: string }> {
  const loaded = await c.kernel.run(commands.document.letter, { documentId }, asJobs(studioId));
  if (loaded.status !== 'done') throw new Error('Loading a document must not need approval.');
  if (loaded.output.archived) return { outcome: 'already' };
  const pdf = await c.printPdf(documentHtml(loaded.output.snapshot));
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  await c.storage.put({
    bucket: 'originals',
    key: loaded.output.storageKey,
    body: pdf,
    contentType: 'application/pdf',
  });
  await c.kernel.run(
    commands.document.recordFile,
    { documentId, sha256, sizeBytes: pdf.byteLength },
    asJobs(studioId),
  );
  return { outcome: 'archived', sha256 };
}

/** A document was issued: make its PDF. */
export const documentArchive = (c: Container) =>
  c.inngest.createFunction(
    {
      id: 'document.archive',
      name: 'Archive the PDF of an issued document',
      triggers: [{ event: 'document/issued' }],
      retries: 4,
      idempotency: 'event.data.documentId',
      // Chromium is heavy: a few at a time.
      concurrency: [{ limit: 3 }],
    },
    async ({ event, step }) => {
      const { studioId, documentId } = parseEvent('document/issued', event.data);
      return step.run('print and keep the PDF', () => archiveDocument(c, studioId, documentId));
    },
  );
