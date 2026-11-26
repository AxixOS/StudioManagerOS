import { describe, expect, it } from 'vitest';
import { formatMoney, minorToDecimal, minorUnitDigits } from './format.ts';

describe('money without floats', () => {
  it('knows how many decimal places a currency has', () => {
    expect(minorUnitDigits('EUR')).toBe(2);
    expect(minorUnitDigits('JPY')).toBe(0);
    expect(minorUnitDigits('KWD')).toBe(3);
  });

  it('writes minor units as an exact decimal', () => {
    expect(minorToDecimal(28900, 'EUR')).toBe('289.00');
    expect(minorToDecimal(5, 'EUR')).toBe('0.05');
    expect(minorToDecimal(0, 'EUR')).toBe('0.00');
    expect(minorToDecimal(1500, 'JPY')).toBe('1500');
    expect(minorToDecimal(1234, 'KWD')).toBe('1.234');
    // 0.1 + 0.2 is the classic float trap; as minor units it is simply 30.
    expect(minorToDecimal(10 + 20, 'EUR')).toBe('0.30');
    expect(minorToDecimal(9_007_199_254_740_991, 'EUR')).toBe('90071992547409.91');
  });

  it('shows cents only when there are some', () => {
    expect(formatMoney(28900, 'EUR', 'en')).toBe('€289');
    expect(formatMoney(28950, 'EUR', 'en')).toBe('€289.50');
    expect(formatMoney(28900, 'GBP', 'en')).toBe('£289');
    expect(formatMoney(150000, 'JPY', 'en')).toBe('¥150,000');
    expect(formatMoney(189000, 'EUR', 'de')).toMatch(/^1\.890\s€$/);
  });

  it('shows the cents always on an invoice or a reminder', () => {
    expect(formatMoney(28900, 'EUR', 'en', { cents: 'always' })).toBe('€289.00');
    expect(formatMoney(28950, 'EUR', 'en', { cents: 'always' })).toBe('€289.50');
    expect(formatMoney(150000, 'JPY', 'en', { cents: 'always' })).toBe('¥150,000');
    expect(formatMoney(3000, 'EUR', 'de-AT', { cents: 'always' })).toMatch(/^€\s30,00$/);
  });
});
