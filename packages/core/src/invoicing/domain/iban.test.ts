import { describe, expect, it } from 'vitest';
import { bicIsValid, ibanForPrint, ibanIsValid, ibanKey } from './iban.ts';

// The examples the standard and the banks publish: they belong to nobody.
const AUSTRIAN = 'AT61 1904 3002 3457 3201';
const GERMAN = 'DE89 3704 0044 0532 0130 00';
const BRITISH = 'GB29 NWBK 6016 1331 9268 19';

describe('an IBAN', () => {
  it('passes when its check digits add up, however it is written', () => {
    for (const iban of [AUSTRIAN, GERMAN, BRITISH, 'at611904300234573201']) {
      expect(ibanIsValid(iban), iban).toBe(true);
    }
  });

  it('fails when a digit was mistyped or two were swapped', () => {
    expect(ibanIsValid('AT61 1904 3002 3457 3202')).toBe(false);
    expect(ibanIsValid('AT61 1904 3002 3457 2301')).toBe(false);
    expect(ibanIsValid('AT61')).toBe(false);
    expect(ibanIsValid('not an iban at all')).toBe(false);
  });

  it('is kept in one spelling and printed four by four', () => {
    expect(ibanKey(' at61 1904 3002 3457 3201 ')).toBe('AT611904300234573201');
    expect(ibanForPrint('AT611904300234573201')).toBe('AT61 1904 3002 3457 3201');
  });
});

describe('a BIC', () => {
  it('has eight or eleven characters', () => {
    expect(bicIsValid('BKAUATWW')).toBe(true);
    expect(bicIsValid('bkau at ww xxx')).toBe(true);
    expect(bicIsValid('BKAUAT')).toBe(false);
  });
});
