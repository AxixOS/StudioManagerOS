import { describe, expect, it } from 'vitest';
import { parseAmount } from './amount.ts';
import { minorToDecimal } from './format.ts';

describe('an amount as a person types it', () => {
  it('is read in the ways people write money', () => {
    expect(parseAmount('290', 'EUR')).toBe(29000);
    expect(parseAmount(' 290,50 ', 'EUR')).toBe(29050);
    expect(parseAmount('290.5', 'EUR')).toBe(29050);
    expect(parseAmount('290,-', 'EUR')).toBe(29000);
    expect(parseAmount('1.890', 'EUR')).toBe(189000);
    expect(parseAmount('1.890,00', 'EUR')).toBe(189000);
    expect(parseAmount('1,890.00', 'EUR')).toBe(189000);
    expect(parseAmount('1 890', 'EUR')).toBe(189000);
    expect(parseAmount('1\u00a0890,50', 'EUR')).toBe(189050);
    expect(parseAmount('1’890.50', 'CHF')).toBe(189050);
    expect(parseAmount('12.345.678,90', 'EUR')).toBe(1234567890);
    expect(parseAmount('0,99', 'EUR')).toBe(99);
  });

  it('is refused when it is not one amount, and never rounded', () => {
    for (const typed of [
      '',
      'abc',
      '-5',
      '0',
      '0,00',
      '290 €',
      '290,5055',
      '1234,567',
      '12,34,56',
      '1..5',
      '1.890.00',
      '1 890.000',
      '1.89,0,5',
      '290 or 300',
      '9'.repeat(30),
    ]) {
      expect(parseAmount(typed, 'EUR'), typed).toBeUndefined();
    }
  });

  it('reads one mark before three digits as thousands, the way "1.890" and "1,890" are meant', () => {
    // The other reading would be a price with three decimals, which nobody writes in euros.
    // The list shows the saved price written out, so a slip of the finger is seen at once.
    expect(parseAmount('1,890', 'EUR')).toBe(189000);
    expect(parseAmount('290,505', 'EUR')).toBe(29050500);
    expect(parseAmount('1.89', 'EUR')).toBe(189);
  });

  it('asks the currency how many decimals an amount may have', () => {
    // The yen has none: what is typed is the amount, and a decimal is not one.
    expect(parseAmount('15000', 'JPY')).toBe(15000);
    expect(parseAmount('15,000', 'JPY')).toBe(15000);
    expect(parseAmount('15000.50', 'JPY')).toBeUndefined();
    expect(parseAmount('15000,5', 'JPY')).toBeUndefined();
    // The Kuwaiti dinar has three: "1.234" is one dinar and 234 fils, not a thousand.
    expect(parseAmount('1.234', 'KWD')).toBe(1234);
    expect(parseAmount('1,234', 'KWD')).toBe(1234);
    expect(parseAmount('12.5', 'KWD')).toBe(12500);
    expect(parseAmount('1,234.500', 'KWD')).toBe(1234500);
    expect(parseAmount('1.2345', 'KWD')).toBeUndefined();
  });

  it('reads no amount in something that is not a currency', () => {
    for (const currency of ['', 'eur', 'EURO', '€', 'E U', '<b>']) {
      expect(parseAmount('290', currency), currency).toBeUndefined();
    }
  });

  it('reads back exactly what the system writes into the field', () => {
    for (const [amount, currency] of [
      [1, 'EUR'],
      [99, 'EUR'],
      [100, 'EUR'],
      [29050, 'EUR'],
      [189000, 'EUR'],
      [100000, 'EUR'],
      [15000, 'JPY'],
      [1, 'JPY'],
      [1234, 'KWD'],
      [5, 'KWD'],
      [1234500, 'KWD'],
    ] as const) {
      expect(parseAmount(minorToDecimal(amount, currency), currency), currency).toBe(amount);
    }
  });
});
