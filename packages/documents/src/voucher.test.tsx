/** @jsxRuntime automatic */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VoucherDocument, type VoucherFacts } from './voucher.tsx';

const voucher: VoucherFacts = {
  locale: 'de',
  studioName: 'Atelier Nord (demo)',
  studioHost: 'atelier-nord.example',
  kind: 'value',
  productName: 'Geschenkgutschein',
  value: '€ 100,00',
  code: 'ABCD-EFGH-JKLM',
  validUntil: null,
  recipientName: 'Eva Huber',
  message: 'Alles Gute!',
};

const text = (facts: VoucherFacts): string =>
  renderToStaticMarkup(<VoucherDocument voucher={facts} />).replace(/<[^>]+>/g, ' ');

describe('a voucher, drawn once for the screen and the PDF', () => {
  it('says what it is worth, for whom, its code and where it is redeemed, in its own language', () => {
    const words = text(voucher);
    for (const part of [
      'Gutschein',
      'Für Eva Huber',
      'Im Wert von',
      '€ 100,00',
      'ABCD-EFGH-JKLM',
      'Alles Gute!',
    ]) {
      expect(words).toContain(part);
    }
    expect(words).toContain('Einzulösen bei Atelier Nord (demo) · atelier-nord.example');
    // No end date unless the studio set one.
    expect(words).not.toContain('Gültig bis');
  });

  it('names the session of a session voucher, and the last day where the studio set a limit', () => {
    const words = text({
      ...voucher,
      locale: 'en',
      kind: 'session',
      productName: 'Family session',
      validUntil: '2029-11-20',
      recipientName: null,
      message: null,
    });
    expect(words).toContain('Good for');
    expect(words).toContain('Family session');
    expect(words).toContain('Valid until');
    expect(words).toContain('20 November 2029');
    expect(words).not.toContain('For ');
  });
});
