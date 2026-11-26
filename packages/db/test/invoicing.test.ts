/**
 * What the database itself guarantees about invoices (ADR 0008), whatever code
 * asks: an issued document is never changed or deleted, its lines are frozen
 * with it, and a series of numbers has no gaps and no doubles, even when two
 * documents are issued at the same moment.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queries, type Database, type StudioTx } from '../src/index.ts';
import { demoPeople, demoStudios } from '../src/local/index.ts';
import { failureOf, openDatabase } from './helpers.ts';

const A = demoStudios.a;
const CHECK_VIOLATION = '23514';
const NOW = new Date('2026-11-19T10:00:00Z');
const LINE = {
  description: 'Portrait session',
  quantityMilli: 1000,
  unitPriceMinor: 18_000,
  rateBp: 2000,
  discountMinor: 0,
};

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

afterAll(async () => {
  await db.close();
});

async function draft(tx: StudioTx, kind: 'invoice' | 'quote' = 'invoice') {
  const document = await queries.invoicing.insertDocument(tx, {
    studioId: A.id,
    kind,
    appointmentId: null,
    correctsId: null,
    fromQuoteId: null,
    clientId: null,
    locale: 'de',
    currency: 'EUR',
    taxMode: 'standard',
    pricesIncludeTax: true,
    discountMinor: 0,
    showCompany: true,
    serviceFrom: '2026-11-19',
    serviceUntil: null,
    validUntil: null,
    note: null,
    grossMinor: 18_000,
    now: NOW,
  });
  await queries.invoicing.replaceLines(tx, A.id, document.id, [LINE]);
  return document;
}

async function issue(tx: StudioTx, documentId: string, year: number) {
  const sequence = await queries.invoicing.nextSequence(tx, A.id, 'quote', year);
  await queries.invoicing.markIssued(tx, documentId, {
    number: `A-${String(year)}-${String(sequence).padStart(4, '0')}`,
    issuedAt: NOW,
    issuedBy: demoPeople.ownerA.id,
    issueDate: `${String(year)}-11-19`,
    dueDate: null,
    snapshot: { test: true },
    grossMinor: 18_000,
  });
  return sequence;
}

describe('an issued document', () => {
  it('cannot be changed, deleted or made a draft again', async () => {
    const id = await db.withStudio(A.id, async (tx) => {
      const document = await draft(tx, 'quote');
      await issue(tx, document.id, 2091);
      return document.id;
    });
    for (const change of [
      sql`update documents set note = 'changed' where id = ${id}`,
      sql`update documents set status = 'draft', number = null where id = ${id}`,
      sql`update documents set deleted_at = now() where id = ${id}`,
    ]) {
      expect(await failureOf(() => db.withStudio(A.id, (tx) => tx.execute(change)))).toBe(
        CHECK_VIOLATION,
      );
    }
    // The application's role has no DELETE at all; the table's owner is refused by the trigger.
    expect(
      await failureOf(() =>
        db.withStudio(A.id, (tx) => tx.execute(sql`delete from documents where id = ${id}`)),
      ),
    ).toBeDefined();
  });

  it('keeps its lines as they were', async () => {
    const id = await db.withStudio(A.id, async (tx) => {
      const document = await draft(tx, 'quote');
      await issue(tx, document.id, 2092);
      return document.id;
    });
    const changes: ((tx: StudioTx) => Promise<unknown>)[] = [
      (tx: StudioTx) => queries.invoicing.replaceLines(tx, A.id, id, []),
      (tx: StudioTx) =>
        tx.execute(sql`update document_lines set unit_price_minor = 1 where document_id = ${id}`),
      (tx: StudioTx) => queries.invoicing.replaceLines(tx, A.id, id, [LINE, LINE]),
    ];
    for (const change of changes) {
      expect(await failureOf(() => db.withStudio(A.id, change))).toBe(CHECK_VIOLATION);
    }
    const lines = await db.withStudio(A.id, (tx) => queries.invoicing.linesOf(tx, id));
    expect(lines.map((line) => line.unitPriceMinor)).toEqual([18_000]);
  });

  it('a draft can still be changed, removed and put back', async () => {
    await db.withStudio(A.id, async (tx) => {
      const document = await draft(tx);
      await queries.invoicing.replaceLines(tx, A.id, document.id, [LINE, LINE]);
      expect(await queries.invoicing.setDraftRemoved(tx, document.id, NOW, NOW)).toBe(true);
      expect(await queries.invoicing.setDraftRemoved(tx, document.id, null, NOW)).toBe(true);
      expect(await queries.invoicing.linesOf(tx, document.id)).toHaveLength(2);
    });
  });
});

describe('a series of numbers', () => {
  it('has no gaps and no doubles when two are issued at the same moment', async () => {
    const [one, two] = await db.withStudio(A.id, async (tx) => [
      await draft(tx, 'quote'),
      await draft(tx, 'quote'),
    ]);
    const numbers = await Promise.all(
      [one, two].map((document) => db.withStudio(A.id, (tx) => issue(tx, document.id, 2093))),
    );
    expect(numbers.sort()).toEqual([1, 2]);
  });

  it('gives a number back when the issue that took it is rolled back', async () => {
    const document = await db.withStudio(A.id, (tx) => draft(tx, 'quote'));
    await db
      .withStudio(A.id, async (tx) => {
        await issue(tx, document.id, 2094);
        throw new Error('rolled back on purpose');
      })
      .catch(() => undefined);
    expect(await db.withStudio(A.id, (tx) => issue(tx, document.id, 2094))).toBe(1);
  });
});
