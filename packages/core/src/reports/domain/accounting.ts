/**
 * The accounting export (ADR 0060): a plain CSV of documents, and postings in
 * BMD's import format for Austrian accountants. BMD's file is a semicolon CSV
 * with a decimal comma and days as `DD.MM.YYYY`, one row per document and tax
 * rate: the client's account against the revenue account of that rate. The
 * account numbers and tax codes are defaults in one place, for the
 * accountant to confirm (⚖).
 *
 * Pure code.
 */

export interface ExportDocument {
  kind: 'invoice' | 'credit_note';
  number: string;
  issueDate: string;
  currency: string;
  client: string;
  company: string | null;
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
  /** What its lines add up to, per tax rate. */
  rates: readonly { rateBp: number; netMinor: number; taxMinor: number }[];
  paidMinor: number;
  openMinor: number;
}

/** BMD's defaults (⚖ the accountant confirms): one client account, a revenue account per rate. */
export const BMD_ACCOUNTS = {
  clients: '20000',
  revenueByRate: { 2000: '4000', 1300: '4013', 1000: '4010', 0: '4020' } as Record<number, string>,
  otherRate: '4090',
  /** Ausgangsrechnung. */
  symbol: 'AR',
  /** Debit. */
  code: '1',
  /** Output tax; none where there is no tax. */
  taxCode: (rateBp: number): string => (rateBp > 0 ? '1' : '0'),
} as const;

export const BMD_COLUMNS = [
  'satzart',
  'konto',
  'gkonto',
  'belegnr',
  'belegdatum',
  'buchsymbol',
  'buchcode',
  'prozent',
  'steuercode',
  'betrag',
  'steuer',
  'text',
] as const;

/** Minor units as BMD writes them: a decimal comma, two places, a minus in front. */
export function bmdAmount(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const whole = Math.abs(minor);
  return `${sign}${String(Math.floor(whole / 100))},${String(whole % 100).padStart(2, '0')}`;
}

export const bmdDay = (day: string): string =>
  `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

/** A text field: no separator, no quote and no line break can break the row. */
const bmdText = (text: string): string =>
  text
    .replace(/[;"\r\n]+/g, ' ')
    .trim()
    .slice(0, 60);

/** BMD postings: a header, then one row per document and tax rate. */
export function bmdPostings(documents: readonly ExportDocument[]): string {
  const rows = documents.flatMap((document) => {
    const sign = document.kind === 'credit_note' ? -1 : 1;
    const label = `${document.kind === 'credit_note' ? 'Korrektur' : 'Rechnung'} ${document.number} ${document.company ?? document.client}`;
    return document.rates.map((rate) =>
      [
        '0',
        BMD_ACCOUNTS.clients,
        BMD_ACCOUNTS.revenueByRate[rate.rateBp] ?? BMD_ACCOUNTS.otherRate,
        document.number,
        bmdDay(document.issueDate),
        BMD_ACCOUNTS.symbol,
        BMD_ACCOUNTS.code,
        bmdAmount(rate.rateBp).replace(/,00$/, ''),
        BMD_ACCOUNTS.taxCode(rate.rateBp),
        bmdAmount(sign * (rate.netMinor + rate.taxMinor)),
        bmdAmount(sign * rate.taxMinor),
        bmdText(label),
      ].join(';'),
    );
  });
  return `${[BMD_COLUMNS.join(';'), ...rows].join('\r\n')}\r\n`;
}

/** A field of the plain CSV: quoted where it must be, its quotes doubled. */
const csvField = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

const decimal = (minor: number): string => {
  const sign = minor < 0 ? '-' : '';
  const whole = Math.abs(minor);
  return `${sign}${String(Math.floor(whole / 100))}.${String(whole % 100).padStart(2, '0')}`;
};

export const CSV_COLUMNS = [
  'kind',
  'number',
  'issue_date',
  'client',
  'company',
  'currency',
  'net',
  'tax',
  'gross',
  'paid',
  'open',
] as const;

/** The plain CSV: one row per document, amounts with a decimal point, a credit note negative. */
export function documentsCsv(documents: readonly ExportDocument[]): string {
  const rows = documents.map((document) => {
    const sign = document.kind === 'credit_note' ? -1 : 1;
    return [
      document.kind,
      document.number,
      document.issueDate,
      document.client,
      document.company ?? '',
      document.currency,
      decimal(sign * document.netMinor),
      decimal(sign * document.taxMinor),
      decimal(sign * document.grossMinor),
      decimal(document.paidMinor),
      decimal(document.openMinor),
    ]
      .map(csvField)
      .join(',');
  });
  return `${[CSV_COLUMNS.join(','), ...rows].join('\r\n')}\r\n`;
}
