/** @jsxRuntime automatic */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ContractDocument, type ContractFacts } from './contract.tsx';

const HASH = 'a'.repeat(64);
const contract: ContractFacts = {
  locale: 'en',
  title: 'Photography contract',
  studioName: 'Harbour Light Studio (demo)',
  blocks: [
    { kind: 'heading', text: 'Photography contract' },
    { kind: 'paragraph', text: 'Eva Huber pays <b>€480.00</b>.' },
    { kind: 'heading', text: 'The photographs' },
  ],
  contentHash: HASH,
  timeZone: 'Europe/London',
  sentAt: '2026-11-24T10:00:00.000Z',
  executedAt: '2026-11-25T09:30:00.000Z',
  signatures: [
    {
      party: 'client',
      signerName: 'Eva Huber',
      method: 'drawn',
      mark: 'M10,10 40,60 90,20',
      consent: 'I have read this contract and sign it electronically.',
      contentHash: HASH,
      signedAt: '2026-11-24T18:00:00.000Z',
      ipAddress: '192.0.2.10',
      userAgent: 'Test browser',
    },
    {
      party: 'studio',
      signerName: 'Mara Studio',
      method: 'typed',
      mark: 'Mara Studio',
      consent: 'I have read this contract and sign it electronically.',
      contentHash: HASH,
      signedAt: '2026-11-25T09:30:00.000Z',
      ipAddress: null,
      userAgent: null,
    },
  ],
};

const html = (facts: ContractFacts) => renderToStaticMarkup(<ContractDocument contract={facts} />);
const text = (facts: ContractFacts) => html(facts).replace(/<[^>]+>/g, ' ');

describe('a contract, drawn once for the admin, the portal and the PDF', () => {
  it('says what it says, who signed it and how, and its audit trail with the hash', () => {
    const words = text(contract);
    for (const part of [
      'Photography contract',
      'The photographs',
      'Eva Huber',
      'Drawn signature',
      'Typed signature',
      'Audit trail',
      'Signed by',
      '192.0.2.10',
      'Test browser',
      'not known',
      HASH,
      '24 November 2026',
    ]) {
      expect(words, part).toContain(part);
    }
    // The title is drawn once, though the template begins with it.
    expect(words.split('Photography contract').length - 1).toBe(1);
  });

  it('draws nothing a studio typed as markup, and only a drawing that is one', () => {
    expect(html(contract)).toContain('&lt;b&gt;€480.00&lt;/b&gt;');
    expect(html(contract)).toContain('<path d="M10,10 40,60 90,20"');
    const forged = {
      ...contract,
      signatures: [{ ...contract.signatures[0], mark: 'M1,1" onload="x' } as never],
    };
    expect(html(forged)).not.toContain('<path');
    expect(html(forged)).not.toContain('onload');
  });

  it('as a draft has no signatures and no trail', () => {
    const draft = {
      ...contract,
      contentHash: null,
      sentAt: null,
      executedAt: null,
      signatures: [],
    };
    expect(text(draft)).not.toContain('Audit trail');
    expect(text(draft)).not.toContain('Signatures');
  });
});
