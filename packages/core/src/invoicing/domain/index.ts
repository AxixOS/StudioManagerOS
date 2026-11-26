/**
 * Invoices, quotes and credit notes (ADRs 0008, 0050): what lines add up to,
 * what must be on an invoice before it is issued, how it is numbered, and the
 * notes where no VAT is charged. Pure code.
 */
export {
  issueProblems,
  RECIPIENT_UID_ABOVE_MINOR,
  type IssueCheck,
  type IssueProblem,
  type Party,
} from './checklist.ts';
export { bicIsValid, ibanForPrint, ibanIsValid, ibanKey } from './iban.ts';
export {
  daysBetween,
  dueDateOf,
  paymentState,
  REMINDER_STAGES,
  reminderDue,
  type PaymentState,
  type PaymentStatus,
} from './ledger.ts';
export { taxNote, TAX_WORDING } from './notes.ts';
export { parseQuantity, quantityForInput } from './quantity.ts';
export {
  buildSnapshot,
  snapshotSchema,
  type DocumentSnapshot,
  type SnapshotInput,
  type SnapshotParty,
} from './snapshot.ts';
export { DOCUMENT_KINDS, documentNumber, NUMBER_PREFIX, type DocumentKind } from './numbering.ts';
export {
  euCountryOf,
  ratesFor,
  reverseChargePossible,
  standardRate,
  TAX_COUNTRIES,
  TAX_RATES,
  vatIdKey,
  type TaxCountry,
} from './tax.ts';
export {
  computeTotals,
  lineAmount,
  shareOut,
  TAX_MODES,
  TotalsError,
  type DocumentLine,
  type RateTotal,
  type TaxMode,
  type Totals,
  type TotalsInput,
} from './totals.ts';
