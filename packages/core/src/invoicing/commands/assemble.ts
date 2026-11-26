/**
 * A draft as the document it would become (ADR 0008): the studio from its
 * legal profile, the client and their company as they are now, the lines
 * added up, the § 11 checklist, and the snapshot the one renderer draws. A
 * draft's preview and the issued document are built by this one function, so
 * what a person approves is what is issued.
 */
import { queries, type StudioTx } from '@studio/db';
import { storedLegalProfile } from '../../site/commands/legal.ts';
import { issueProblems, type IssueProblem } from '../domain/checklist.ts';
import { taxNote } from '../domain/notes.ts';
import { buildSnapshot, type DocumentSnapshot, type SnapshotParty } from '../domain/snapshot.ts';
import type { TaxCountry } from '../domain/tax.ts';
import { computeTotals, TotalsError, type DocumentLine, type Totals } from '../domain/totals.ts';
import { settingsOf } from './settings.ts';

export interface Assembled {
  document: queries.invoicing.Document;
  lines: DocumentLine[];
  /** `undefined` when the lines cannot be added up; `problems` says why. */
  totals: Totals | undefined;
  /** What stops it being issued. Empty: it can be. */
  problems: IssueProblem[];
  /** The document as it would read if issued now, without its number and date. */
  snapshot: DocumentSnapshot | undefined;
}

const toLine = (row: queries.invoicing.DocumentLineRow): DocumentLine => ({
  description: row.description,
  quantityMilli: row.quantityMilli,
  unitPriceMinor: row.unitPriceMinor,
  rateBp: row.rateBp,
  discountMinor: row.discountMinor,
});

const clientName = (client: { firstName: string; lastName: string }): string =>
  `${client.firstName} ${client.lastName}`.trim();

/** The client as the recipient: the company first when it is shown (ADR 0008, the old system's switch). */
async function buyerOf(
  tx: StudioTx,
  document: queries.invoicing.Document,
): Promise<{ party: SnapshotParty; business: boolean }> {
  const client =
    document.clientId === null
      ? undefined
      : await queries.clients.findClient(tx, document.clientId);
  if (client === undefined) {
    return {
      party: {
        company: null,
        name: '',
        street: null,
        postcode: null,
        city: null,
        country: null,
        vatId: null,
        email: null,
      },
      business: false,
    };
  }
  const company =
    client.companyId === null ? undefined : await queries.clients.findCompany(tx, client.companyId);
  const shown = company !== undefined && document.showCompany ? company : undefined;
  // The company's address where it has one, else the person's.
  const place = shown?.street != null ? shown : client;
  return {
    party: {
      company: shown?.name ?? null,
      name: clientName(client),
      street: place.street,
      postcode: place.postcode,
      city: place.city,
      country: place.country,
      vatId: shown?.vatId ?? null,
      email: client.email,
    },
    business: shown !== undefined,
  };
}

export async function assemble(
  tx: StudioTx,
  document: queries.invoicing.Document,
  extra: {
    number?: string | null;
    issueDate?: string | null;
    dueDate?: string | null;
  } = {},
): Promise<Assembled> {
  const lines = (await queries.invoicing.linesOf(tx, document.id)).map(toLine);
  const settings = settingsOf(await queries.invoicing.findInvoiceSettings(tx));
  const profile = storedLegalProfile(await queries.site.findSiteSettings(tx));
  const seller = {
    company: null,
    name: profile?.businessName ?? '',
    street: profile?.street ?? null,
    postcode: profile?.postcode ?? null,
    city: profile?.city ?? null,
    country: profile?.country ?? null,
    vatId: profile?.vatId ?? null,
    email: profile?.email ?? null,
    phone: profile?.phone ?? null,
  };
  const buyer = await buyerOf(tx, document);
  const taxMode = document.taxMode;

  let totals: Totals | undefined;
  const problems: IssueProblem[] = [];
  try {
    totals = computeTotals({
      lines,
      discountMinor: document.discountMinor,
      pricesIncludeTax: document.pricesIncludeTax,
      taxMode,
    });
  } catch (error) {
    if (!(error instanceof TotalsError)) throw error;
    problems.push({
      path: error.code === 'discount_too_high' ? 'discount' : 'lines',
      code: error.code,
    });
  }

  if (document.kind !== 'quote') {
    problems.push(
      ...issueProblems({
        seller,
        buyer: { ...buyer.party, business: buyer.business },
        serviceFrom: document.serviceFrom,
        serviceUntil: document.serviceUntil,
        lines,
        taxMode,
        country: settings.country as TaxCountry,
        currency: document.currency,
        grossMinor: totals?.grossMinor ?? 0,
      }),
    );
  } else if (lines.length === 0) {
    problems.push({ path: 'lines', code: 'lines_missing' });
  }
  if (document.clientId === null) problems.push({ path: 'clientId', code: 'client_missing' });
  // A VAT number added to the legal details after the studio chose the small-business mode.
  if (settings.taxMode === 'small_business' && seller.vatId !== null) {
    problems.push({ path: 'taxMode', code: 'small_business_has_vat_id' });
  }

  const corrected =
    document.correctsId === null
      ? undefined
      : await queries.invoicing.findDocument(tx, document.correctsId);
  const snapshot =
    totals === undefined
      ? undefined
      : buildSnapshot({
          kind: document.kind,
          number: extra.number ?? null,
          locale: document.locale === 'de' ? 'de' : 'en',
          currency: document.currency,
          issueDate: extra.issueDate ?? null,
          dueDate: extra.dueDate ?? null,
          validUntil: document.validUntil,
          serviceFrom: document.serviceFrom,
          serviceUntil: document.serviceUntil,
          corrects:
            corrected?.number == null || corrected.issueDate === null
              ? null
              : { number: corrected.number, issueDate: corrected.issueDate },
          seller,
          buyer: buyer.party,
          lines,
          totals,
          pricesIncludeTax: document.pricesIncludeTax,
          discountMinor: document.discountMinor,
          taxMode,
          taxNote: taxNote(taxMode, document.locale === 'de' ? 'de' : 'en'),
          note: document.note,
          payment:
            document.kind === 'invoice' && settings.iban !== null && settings.accountHolder !== null
              ? { accountHolder: settings.accountHolder, iban: settings.iban, bic: settings.bic }
              : null,
        });
  return { document, lines, totals, problems, snapshot };
}
