import { describe, expect, it } from 'vitest';
import { issueProblems, type IssueCheck } from './checklist.ts';
import { documentNumber } from './numbering.ts';
import { taxNote, TAX_WORDING } from './notes.ts';
import { euCountryOf, reverseChargePossible, standardRate, vatIdKey } from './tax.ts';

/** An invented studio and an invented client. Every detail belongs to nobody. */
const complete: IssueCheck = {
  seller: {
    name: 'Lichtwerk Fotostudio e.U.',
    street: 'Beispielgasse 1',
    postcode: '1070',
    city: 'Wien',
    country: 'Österreich',
    vatId: 'ATU00000000',
  },
  buyer: {
    name: 'Eva Huber',
    street: 'Musterweg 2',
    postcode: '4020',
    city: 'Linz',
    country: 'Österreich',
    vatId: null,
    business: false,
  },
  serviceFrom: '2026-11-24',
  serviceUntil: null,
  lines: [
    {
      description: 'Portrait session',
      quantityMilli: 1000,
      unitPriceMinor: 18_000,
      rateBp: 2000,
      discountMinor: 0,
    },
  ],
  taxMode: 'standard',
  country: 'AT',
  currency: 'EUR',
  grossMinor: 18_000,
};

const codes = (change: Partial<IssueCheck>) =>
  issueProblems({ ...complete, ...change }).map((problem) => `${problem.path} ${problem.code}`);

describe('the § 11 checklist', () => {
  it('lets a complete invoice be issued', () => {
    expect(issueProblems(complete)).toEqual([]);
  });

  it('asks for the studio’s name, address and UID', () => {
    expect(codes({ seller: { ...complete.seller, name: ' ', city: null, vatId: null } })).toEqual([
      'seller.name seller_name_missing',
      'seller.address seller_address_missing',
      'seller.vatId seller_vat_id_missing',
    ]);
  });

  it('does not ask a small business for a UID it may not have', () => {
    expect(
      codes({ taxMode: 'small_business', seller: { ...complete.seller, vatId: null } }),
    ).toEqual([]);
  });

  it('asks for the client’s name and address', () => {
    expect(codes({ buyer: { ...complete.buyer, name: '', street: null } })).toEqual([
      'buyer.name buyer_name_missing',
      'buyer.address buyer_address_missing',
    ]);
  });

  it('asks a business client for its UID above € 10,000, and only then', () => {
    const business = { ...complete.buyer, business: true };
    expect(codes({ buyer: business, grossMinor: 1_000_000 })).toEqual([]);
    expect(codes({ buyer: business, grossMinor: 1_000_001 })).toEqual([
      'buyer.vatId buyer_vat_id_missing',
    ]);
    expect(codes({ buyer: complete.buyer, grossMinor: 5_000_000 })).toEqual([]);
    expect(codes({ buyer: { ...business, vatId: 'ATU11111111' }, grossMinor: 5_000_000 })).toEqual(
      [],
    );
  });

  it('allows reverse charge only for a business in another EU country', () => {
    const german = { ...complete.buyer, business: true, vatId: 'DE123456789' };
    expect(codes({ taxMode: 'reverse_charge', buyer: german })).toEqual([]);
    expect(
      codes({ taxMode: 'reverse_charge', buyer: { ...german, vatId: 'ATU11111111' } }),
    ).toEqual(['buyer.vatId reverse_charge_not_possible']);
    expect(codes({ taxMode: 'reverse_charge', buyer: complete.buyer })).toEqual([
      'buyer.vatId reverse_charge_not_possible',
    ]);
  });

  it('asks for the date or the period of the service, the right way round', () => {
    expect(codes({ serviceFrom: null })).toEqual(['serviceFrom service_date_missing']);
    expect(codes({ serviceUntil: '2026-11-25' })).toEqual([]);
    expect(codes({ serviceUntil: '2026-11-23' })).toEqual([
      'serviceUntil service_period_backwards',
    ]);
  });

  it('asks for at least one line, each described, at a rate the country has', () => {
    expect(codes({ lines: [] })).toEqual(['lines lines_missing']);
    const [first] = complete.lines;
    if (first === undefined) throw new Error('A line is needed.');
    expect(
      codes({
        lines: [first, { ...first, description: ' ', rateBp: 1900 }],
      }),
    ).toEqual(['lines.1.description line_description_missing', 'lines.1.rateBp rate_not_allowed']);
    // A German studio has 19 %, an Austrian one does not; no VAT at all has no rate to check.
    expect(codes({ country: 'DE', lines: [{ ...first, rateBp: 1900 }] })).toEqual([]);
    expect(codes({ taxMode: 'small_business', lines: [{ ...first, rateBp: 1900 }] })).toEqual([]);
  });
});

describe('numbers', () => {
  it('run per kind and year, from 0001', () => {
    expect(documentNumber('invoice', 2026, 1)).toBe('2026-0001');
    expect(documentNumber('credit_note', 2026, 12)).toBe('K-2026-0012');
    expect(documentNumber('quote', 2027, 345)).toBe('A-2027-0345');
    expect(documentNumber('invoice', 2026, 12_345)).toBe('2026-12345');
    expect(() => documentNumber('invoice', 2026, 0)).toThrow();
  });
});

describe('the notes where no VAT is charged', () => {
  it('are drafts, in both languages, and none for standard VAT', () => {
    expect(TAX_WORDING.status).toBe('draft');
    expect(taxNote('standard', 'de')).toBeNull();
    expect(taxNote('small_business', 'de')).toContain('Kleinunternehmerregelung');
    expect(taxNote('small_business', 'en')).toContain('small business');
    expect(taxNote('reverse_charge', 'de')).toContain('Übergang der Steuerschuld');
    expect(taxNote('reverse_charge', 'en')).toContain('Reverse charge');
  });
});

describe('VAT ids and rates', () => {
  it('reads the country from a VAT id written any way', () => {
    expect(vatIdKey('atu 12.345-678')).toBe('ATU12345678');
    expect(euCountryOf('de 123 456 789')).toBe('DE');
    expect(euCountryOf('EL123456789')).toBe('EL');
    expect(euCountryOf('GB123456789')).toBeUndefined();
    expect(euCountryOf('nonsense')).toBeUndefined();
    expect(reverseChargePossible('AT', 'DE123456789')).toBe(true);
    expect(reverseChargePossible('AT', null)).toBe(false);
  });

  it('knows each country’s standard rate', () => {
    expect(standardRate('AT')).toBe(2000);
    expect(standardRate('DE')).toBe(1900);
  });
});
