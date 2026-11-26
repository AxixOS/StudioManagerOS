import { describe, expect, it } from 'vitest';
import { parseQuantity, quantityForInput } from './quantity.ts';

describe('a typed quantity', () => {
  it('is read in thousandths, with a comma or a point', () => {
    expect(parseQuantity('1')).toBe(1000);
    expect(parseQuantity('1,5')).toBe(1500);
    expect(parseQuantity('1.5')).toBe(1500);
    expect(parseQuantity(' 0,25 ')).toBe(250);
    expect(parseQuantity('2.125')).toBe(2125);
    expect(parseQuantity('12')).toBe(12_000);
  });

  it('is nothing when it is not a positive number with at most three decimals', () => {
    for (const typed of ['', '0', '0,000', '-1', '1,2345', 'one', '1,5,5', '1 000']) {
      expect(parseQuantity(typed), typed).toBeUndefined();
    }
  });

  it('is written back as a person would type it', () => {
    expect(quantityForInput(1500, 'de')).toBe('1,5');
    expect(quantityForInput(1500, 'en')).toBe('1.5');
    expect(quantityForInput(1000, 'de')).toBe('1');
    expect(quantityForInput(12_000, 'en')).toBe('12');
  });
});
