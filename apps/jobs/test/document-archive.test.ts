/**
 * The PDF of an issued document (ADR 0010): the same component and stylesheet
 * the admin shows, printed by Chromium, kept once with its SHA-256. The text
 * of the PDF is read back to show it says what the screen says.
 */
import { createHash } from 'node:crypto';
import { commands } from '@studio/core';
import type { DocumentSnapshot } from '@studio/core/invoicing';
import type { Kernel } from '@studio/core/kernel';
import type { Storage } from '@studio/storage';
import { extractText, getDocumentProxy } from 'unpdf';
import { afterAll, describe, expect, it } from 'vitest';
import { archiveDocument, documentHtml } from '../src/functions/invoicing/document-archive.ts';
import { closePrinter, printPdf } from '../src/functions/invoicing/pdf.ts';

/** An invented studio and client. Every detail belongs to nobody. */
const snapshot: DocumentSnapshot = {
  edition: 1,
  kind: 'invoice',
  number: '2026-0042',
  locale: 'de',
  currency: 'EUR',
  issueDate: '2026-11-19',
  dueDate: '2026-12-03',
  validUntil: null,
  serviceFrom: '2026-11-18',
  serviceUntil: null,
  corrects: null,
  seller: {
    company: null,
    name: 'Lichtwerk Fotostudio e.U.',
    street: 'Beispielgasse 1',
    postcode: '1070',
    city: 'Wien',
    country: 'Österreich',
    vatId: 'ATU00000000',
    email: 'hallo@lichtwerk.example',
    phone: null,
  },
  buyer: {
    company: 'Huber & Partner GmbH',
    name: 'Eva Huber',
    street: 'Musterweg 2',
    postcode: '4020',
    city: 'Linz',
    country: 'Österreich',
    vatId: null,
    email: 'eva.huber@example.org',
  },
  lines: [
    {
      description: 'Business portrait',
      quantityMilli: 1000,
      unitPriceMinor: 18_000,
      rateBp: 2000,
      discountMinor: 0,
      amountMinor: 18_000,
    },
  ],
  pricesIncludeTax: true,
  discountMinor: 0,
  taxMode: 'standard',
  rates: [{ rateBp: 2000, netMinor: 15_000, taxMinor: 3_000, grossMinor: 18_000 }],
  netMinor: 15_000,
  taxMinor: 3_000,
  grossMinor: 18_000,
  taxNote: null,
  note: null,
  payment: { accountHolder: 'Lichtwerk Fotostudio e.U.', iban: 'AT611904300234573201', bic: null },
};

afterAll(async () => {
  await closePrinter();
});

const textOf = async (pdf: Buffer): Promise<{ pages: number; text: string }> => {
  const read = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
  return { pages: read.totalPages, text: read.text.replace(/\s+/g, ' ') };
};

describe('the PDF of a document', () => {
  it('is the page the admin shows, with nothing loaded from elsewhere', () => {
    const html = documentHtml(snapshot);
    expect(html).toMatch(/^<!doctype html><html lang="de">/);
    expect(html).toContain('<title>2026-0042</title>');
    expect(html).toContain('.doc {');
    expect(html).not.toMatch(/<(script|link|img)\b/);
  });

  it('says on one A4 page what the screen says', async () => {
    const pdf = await printPdf(documentHtml(snapshot));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const { pages, text } = await textOf(pdf);
    expect(pages).toBe(1);
    for (const fact of [
      'Rechnung 2026-0042',
      'Huber & Partner GmbH',
      'Eva Huber',
      'UID: ATU00000000',
      'Leistungsdatum',
      'USt 20 %',
      '30,00',
      '180,00',
      'AT61 1904 3002 3457 3201',
    ]) {
      expect(text, fact).toContain(fact);
    }
  }, 60_000);

  it('is kept once, under the key the command gives, with the SHA-256 of what was stored', async () => {
    const stored: { key: string; body: Buffer; contentType: string }[] = [];
    const recorded: unknown[] = [];
    let archived = false;
    const kernel = {
      run(command: unknown, input: unknown) {
        if (command === commands.document.letter) {
          return Promise.resolve({
            status: 'done',
            output: { snapshot, storageKey: 'documents/studio/document.pdf', archived },
          });
        }
        recorded.push(input);
        archived = true;
        return Promise.resolve({ status: 'done', output: { recorded: true } });
      },
    } as unknown as Kernel;
    const storage = {
      put(file: { key: string; body: Buffer; contentType: string }) {
        stored.push(file);
        return Promise.resolve();
      },
    } as unknown as Storage;

    const first = await archiveDocument({ kernel, storage, printPdf }, 'studio', 'document');
    expect(first.outcome).toBe('archived');
    expect(stored).toHaveLength(1);
    const [file] = stored;
    expect(file?.key).toBe('documents/studio/document.pdf');
    expect(file?.contentType).toBe('application/pdf');
    const sha256 = createHash('sha256')
      .update(file?.body ?? Buffer.alloc(0))
      .digest('hex');
    expect(recorded).toEqual([
      { documentId: 'document', sha256, sizeBytes: file?.body.byteLength },
    ]);

    // Asked again, nothing is printed or stored a second time.
    expect(await archiveDocument({ kernel, storage, printPdf }, 'studio', 'document')).toEqual({
      outcome: 'already',
    });
    expect(stored).toHaveLength(1);
  }, 60_000);
});
