import { describe, expect, it } from 'vitest';
import {
  MERGE_FIELDS,
  fieldsIn,
  mergeBlocks,
  mergeProblems,
  readTemplate,
  tokenOf,
} from './merge.ts';
import {
  bytesHash,
  contentHash,
  drawnProblem,
  signatureProblem,
  typedName,
  typedProblem,
} from './signature.ts';
import { contractValues, knownValues, type FieldSources } from './terms.ts';

describe('a contract template', () => {
  it('has the 17 fields the old system had, under the same tokens', () => {
    expect(MERGE_FIELDS).toHaveLength(17);
    expect(tokenOf('client-name')).toBe('[Client Name]');
    expect(tokenOf('state-country')).toBe('[State/Country]');
  });

  it('is read as headings and paragraphs, whatever the line endings', () => {
    const blocks = readTemplate(
      '# Contract\r\n\r\nFirst line\r\nsecond line\r\n\r\n\r\n# Fees\nThe fee is [Total Fee].\n',
    );
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Contract' },
      { kind: 'paragraph', text: 'First line\nsecond line' },
      { kind: 'heading', text: 'Fees' },
      { kind: 'paragraph', text: 'The fee is [Total Fee].' },
    ]);
    expect(readTemplate('#hashtag stays a paragraph')).toEqual([
      { kind: 'paragraph', text: '#hashtag stays a paragraph' },
    ]);
  });

  it('names each field once, and a field that does not exist apart', () => {
    const blocks = readTemplate(
      '[Client Name] and [Client Name] pay [Total Fee] by [Payment Day].',
    );
    expect(fieldsIn(blocks)).toEqual({
      known: ['client-name', 'total-fee'],
      unknown: ['Payment Day'],
    });
  });

  it('is not sent with a field that does not exist, a field without a value, or nothing in it', () => {
    const blocks = readTemplate('[Client Name] pays [Total Fee] by [Payment Day].');
    expect(mergeProblems(blocks, { 'client-name': 'Eva Huber', 'total-fee': '  ' })).toEqual([
      { code: 'unknown-field', token: 'Payment Day' },
      { code: 'missing-field', key: 'total-fee' },
    ]);
    expect(mergeProblems(readTemplate(' \n\n '), {})).toEqual([{ code: 'empty-template' }]);
    expect(mergeProblems(blocks.slice(0, 0), {})).toEqual([{ code: 'empty-template' }]);
  });

  it('fills fields in one pass: a value that looks like a field, or holds a heading, stays words', () => {
    const blocks = readTemplate('[Client Name]\n\nLocation: [Session Location]');
    const merged = mergeBlocks(blocks, {
      'client-name': '# Studio 7 [Total Fee]',
      'session-location': 'North gate\n\n# not the car park',
    });
    expect(merged).toEqual([
      { kind: 'paragraph', text: '# Studio 7 [Total Fee]' },
      { kind: 'paragraph', text: 'Location: North gate # not the car park' },
    ]);
  });

  it('leaves a field without a value where it stands, for the preview to show', () => {
    const merged = mergeBlocks(readTemplate('Due on [Final Due Date] to [Unknown].'), {});
    expect(merged[0]?.text).toBe('Due on [Final Due Date] to [Unknown].');
  });
});

describe('a signature', () => {
  it('drawn, is strokes of whole numbers inside the box, and nothing else', () => {
    expect(drawnProblem('M10,20 30,40 50,60 M100,100 120,110')).toBeNull();
    expect(drawnProblem('')).toBe('signature_missing');
    expect(drawnProblem('M10,20')).toBe('signature_missing');
    expect(drawnProblem('M10,20 700,40')).toBe('signature_unreadable');
    expect(drawnProblem('M10,20 30,250')).toBe('signature_unreadable');
    expect(drawnProblem('M10,20 30,40"><script>')).toBe('signature_unreadable');
    expect(drawnProblem('M1.5,2 3,4')).toBe('signature_unreadable');
  });

  it('drawn, is refused when it is too long, never cut short', () => {
    const long = `M1,1${' 599,199 1,1'.repeat(300)}`;
    expect(long.length).toBeGreaterThan(3000);
    expect(drawnProblem(long)).toBe('signature_too_long');
  });

  it('typed, is the name on one line, at least two letters and at most 120', () => {
    expect(typedName('  Eva \n Huber ')).toBe('Eva Huber');
    expect(typedProblem('E')).toBe('signature_missing');
    expect(typedProblem('x'.repeat(121))).toBe('signature_too_long');
    expect(signatureProblem({ method: 'typed', name: 'Eva Huber' })).toBeNull();
  });
});

describe("a contract's hash", () => {
  const content = {
    title: 'Photography contract',
    locale: 'en',
    blocks: [{ kind: 'paragraph' as const, text: 'Eva Huber pays €180.00.' }],
  };

  it('is the same for the same content, and changes with a word, the language or a heading', () => {
    const hash = contentHash(content);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash({ ...content, blocks: [...content.blocks] })).toBe(hash);
    expect(contentHash({ ...content, locale: 'de' })).not.toBe(hash);
    expect(
      contentHash({ ...content, blocks: [{ kind: 'paragraph', text: 'Eva Huber pays €190.00.' }] }),
    ).not.toBe(hash);
    expect(
      contentHash({ ...content, blocks: [{ kind: 'heading', text: 'Eva Huber pays €180.00.' }] }),
    ).not.toBe(hash);
  });

  it('of a file is the SHA-256 of its bytes', () => {
    expect(bytesHash(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe("a contract's values", () => {
  const sources: FieldSources = {
    locale: 'de',
    timeZone: 'Europe/Vienna',
    today: new Date('2026-11-24T23:30:00Z'),
    studio: {
      name: 'Lichtwerk Fotostudio e.U.',
      email: 'studio@lichtwerk.example',
      phone: null,
      street: 'Neubaugasse 1',
      postcode: '1070',
      city: 'Wien',
      country: 'Österreich',
    },
    client: { name: 'Eva Huber', email: 'eva@example.org', phone: '  ' },
    session: { startsAt: new Date('2026-12-02T09:00:00Z'), type: 'Portrait', location: null },
  };

  it("are filled from the studio, the client and the session, on the studio's clock", () => {
    const values = knownValues(sources);
    expect(values['studio-address']).toBe('Neubaugasse 1');
    expect(values['city-name']).toBe('1070 Wien');
    expect(values['studio-phone']).toBeNull();
    expect(values['client-phone']).toBeNull();
    expect(values['session-date']).toBe('2. Dezember 2026');
    expect(values.today).toBe('25. November 2026');
  });

  it('take what the studio typed over what the app knows, except the day it is signed on', () => {
    const values = contractValues(sources, {
      'client-name': ' Eva und Paul Huber ',
      'total-fee': '€1.200,00',
      'session-location': '',
      today: '1. Jänner 2020',
    });
    expect(values['client-name']).toBe('Eva und Paul Huber');
    expect(values['total-fee']).toBe('€1.200,00');
    expect(values['session-location']).toBeNull();
    expect(values.today).toBe('25. November 2026');
  });
});
