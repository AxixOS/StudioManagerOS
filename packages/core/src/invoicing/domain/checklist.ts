/**
 * What an invoice must state before it may be issued (⚖ § 11 Abs 1 UStG; ADR
 * 0008, plan decision 10, answered on 19 Nov 2026: "Both, as drafted"). Every
 * missing element is a code with the field it belongs to; issuing is refused
 * while any is left, and the screen says which.
 *
 *   - the studio: name, address, and its UID unless it is a small business
 *   - the client: name and address; a business client's UID when the invoice
 *     is over € 10,000, and always under reverse charge
 *   - the date or period of the service
 *   - every line described, and at a rate the studio's country has
 *
 * The issue date and the number are not checked: issuing sets both.
 *
 * Pure code.
 */
import { ratesFor, reverseChargePossible, type TaxCountry } from './tax.ts';
import type { DocumentLine, TaxMode } from './totals.ts';

export interface Party {
  name: string;
  street: string | null;
  postcode: string | null;
  city: string | null;
  country: string | null;
  vatId: string | null;
}

export interface IssueCheck {
  seller: Party;
  /** `business`: the client is a company, or names a VAT id. */
  buyer: Party & { business: boolean };
  serviceFrom: string | null;
  serviceUntil: string | null;
  lines: readonly DocumentLine[];
  taxMode: TaxMode;
  country: TaxCountry;
  currency: string;
  grossMinor: number;
}

export interface IssueProblem {
  path: string;
  code: string;
}

/** Above this gross amount in euros, a business client's UID must be on the invoice. */
export const RECIPIENT_UID_ABOVE_MINOR = 1_000_000;

const blank = (value: string | null): boolean => value === null || value.trim() === '';
const addressMissing = (party: Party): boolean =>
  blank(party.street) || blank(party.postcode) || blank(party.city) || blank(party.country);

export function issueProblems(check: IssueCheck): IssueProblem[] {
  const problems: IssueProblem[] = [];
  const say = (path: string, code: string) => problems.push({ path, code });

  if (blank(check.seller.name)) say('seller.name', 'seller_name_missing');
  if (addressMissing(check.seller)) say('seller.address', 'seller_address_missing');
  if (check.taxMode !== 'small_business' && blank(check.seller.vatId)) {
    say('seller.vatId', 'seller_vat_id_missing');
  }

  if (blank(check.buyer.name)) say('buyer.name', 'buyer_name_missing');
  if (addressMissing(check.buyer)) say('buyer.address', 'buyer_address_missing');
  if (check.taxMode === 'reverse_charge') {
    if (!reverseChargePossible(check.country, check.buyer.vatId)) {
      say('buyer.vatId', 'reverse_charge_not_possible');
    }
  } else if (
    check.buyer.business &&
    check.currency === 'EUR' &&
    check.grossMinor > RECIPIENT_UID_ABOVE_MINOR &&
    blank(check.buyer.vatId)
  ) {
    say('buyer.vatId', 'buyer_vat_id_missing');
  }

  if (check.serviceFrom === null) say('serviceFrom', 'service_date_missing');
  else if (check.serviceUntil !== null && check.serviceUntil < check.serviceFrom) {
    say('serviceUntil', 'service_period_backwards');
  }

  if (check.lines.length === 0) say('lines', 'lines_missing');
  const allowed = ratesFor(check.country);
  check.lines.forEach((line, index) => {
    if (line.description.trim() === '')
      say(`lines.${String(index)}.description`, 'line_description_missing');
    if (check.taxMode === 'standard' && !allowed.includes(line.rateBp)) {
      say(`lines.${String(index)}.rateBp`, 'rate_not_allowed');
    }
  });
  return problems;
}
