/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.

/**
 * A voucher (ADR 0052), drawn once, on screen and as the PDF its email
 * carries: who it is from and for, what it is worth or which session it is,
 * its code, and how long it is valid, if the studio set a limit. Its words are
 * in the voucher's own language and address nobody.
 */
export interface VoucherFacts {
  locale: 'de' | 'en';
  studioName: string;
  /** Where it is redeemed: the studio's own site, e.g. `harbour-light.example`. */
  studioHost: string | null;
  kind: 'session' | 'value';
  productName: string;
  /** Formatted already, in the voucher's currency and language. */
  value: string;
  /** As printed: `ABCD-EFGH-JKLM`. */
  code: string;
  /** `YYYY-MM-DD`, or `null` for no end date. */
  validUntil: string | null;
  recipientName: string | null;
  message: string | null;
}

export const VOUCHER_WORDS = {
  de: {
    title: 'Gutschein',
    for: 'Für',
    worth: 'Im Wert von',
    session: 'Gültig für',
    code: 'Gutscheincode',
    validUntil: 'Gültig bis',
    redeem: 'Einzulösen bei',
  },
  en: {
    title: 'Voucher',
    for: 'For',
    worth: 'Worth',
    session: 'Good for',
    code: 'Voucher code',
    validUntil: 'Valid until',
    redeem: 'Redeemable at',
  },
} as const;

const day = (locale: 'de' | 'en', value: string): string =>
  new Intl.DateTimeFormat(locale === 'de' ? 'de-AT' : 'en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));

export function VoucherDocument({
  voucher,
  titleLevel = 1,
}: {
  voucher: VoucherFacts;
  titleLevel?: 1 | 2;
}) {
  const words = VOUCHER_WORDS[voucher.locale];
  const Title = titleLevel === 1 ? 'h1' : 'h2';
  return (
    <article className="doc doc-voucher" lang={voucher.locale}>
      <p className="doc-voucher-studio">{voucher.studioName}</p>
      <Title className="doc-title">{words.title}</Title>
      {voucher.recipientName !== null && (
        <p className="doc-voucher-for">
          {words.for} {voucher.recipientName}
        </p>
      )}
      <dl className="doc-facts doc-voucher-facts">
        <dt>{voucher.kind === 'value' ? words.worth : words.session}</dt>
        <dd>{voucher.kind === 'value' ? voucher.value : voucher.productName}</dd>
        {voucher.validUntil !== null && (
          <>
            <dt>{words.validUntil}</dt>
            <dd>{day(voucher.locale, voucher.validUntil)}</dd>
          </>
        )}
      </dl>
      {voucher.message !== null && <p className="doc-voucher-message">{voucher.message}</p>}
      <div className="doc-voucher-code">
        <span>{words.code}</span>
        <strong>{voucher.code}</strong>
      </div>
      <p className="doc-small doc-voucher-redeem">
        {words.redeem} {voucher.studioName}
        {voucher.studioHost === null ? '' : ` · ${voucher.studioHost}`}
      </p>
    </article>
  );
}
