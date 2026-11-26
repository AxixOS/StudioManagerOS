/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads:
// the jobs app runs it through tsx, which would otherwise expect React in scope.
/**
 * The one renderer of an invoice, a quote and a credit note (ADR 0010). It
 * takes a snapshot and nothing else: no data fetching, no state. The admin
 * draws it on screen; the jobs app prints the same markup, with the same
 * stylesheet (`DOCUMENT_CSS`), to the archived PDF.
 *
 * Every class starts with `doc-`, so the stylesheet touches nothing else on
 * the page that shows it.
 */
import { formatMoney } from '@studio/core/money';
import { ibanForPrint, type DocumentSnapshot, type SnapshotParty } from '@studio/core/invoicing';
import { DOCUMENT_WORDS, type DocumentWords } from './words.ts';

const date = (value: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );

const quantity = (milli: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(milli / 1000);

const percent = (bp: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(bp / 100) + ' %';

function Party({ party, words }: { party: SnapshotParty; words: DocumentWords }) {
  const place = [party.postcode, party.city].filter(Boolean).join(' ');
  return (
    <address className="doc-party">
      {party.company !== null && <strong className="doc-party-company">{party.company}</strong>}
      <span className={party.company === null ? 'doc-party-company' : undefined}>{party.name}</span>
      {party.street !== null && <span>{party.street}</span>}
      {place !== '' && <span>{place}</span>}
      {party.country !== null && <span>{party.country}</span>}
      {party.vatId !== null && (
        <span>
          {words.vatId}: {party.vatId}
        </span>
      )}
    </address>
  );
}

/**
 * `titleLevel`: the document’s title is the page’s heading in the PDF, where the document
 * stands alone, and a heading below the page’s own where a screen shows it.
 */
export function StudioDocument({
  snapshot,
  titleLevel = 1,
}: {
  snapshot: DocumentSnapshot;
  titleLevel?: 1 | 2;
}) {
  const Title = titleLevel === 1 ? 'h1' : 'h2';
  const words = DOCUMENT_WORDS[snapshot.locale];
  const locale = snapshot.locale === 'de' ? 'de-AT' : 'en-GB';
  // On a document every amount shows its cents, whole or not: € 30,00, never € 30.
  const money = (minor: number) =>
    formatMoney(minor, snapshot.currency, locale, { cents: 'always' });
  const draft = snapshot.number === null;
  const anyLineDiscount = snapshot.lines.some((line) => line.discountMinor > 0);
  const charged = snapshot.taxMode === 'standard';

  return (
    <article className="doc" lang={snapshot.locale} data-kind={snapshot.kind}>
      <header className="doc-head">
        <div className="doc-seller">
          <strong className="doc-seller-name">{snapshot.seller.name}</strong>
          <span>
            {[
              snapshot.seller.street,
              [snapshot.seller.postcode, snapshot.seller.city].filter(Boolean).join(' '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {snapshot.seller.email !== null && (
            <span>
              {words.email}: {snapshot.seller.email}
            </span>
          )}
          {snapshot.seller.phone !== null && (
            <span>
              {words.phone}: {snapshot.seller.phone}
            </span>
          )}
          {snapshot.seller.vatId !== null && (
            <span>
              {words.vatId}: {snapshot.seller.vatId}
            </span>
          )}
        </div>
      </header>

      <section className="doc-addresses">
        <Party party={snapshot.buyer} words={words} />
        <dl className="doc-facts">
          <dt>{words.number}</dt>
          <dd>{snapshot.number ?? words.draft}</dd>
          {snapshot.issueDate !== null && (
            <>
              <dt>{words.issueDate}</dt>
              <dd>{date(snapshot.issueDate, locale)}</dd>
            </>
          )}
          {snapshot.serviceFrom !== null && (
            <>
              <dt>{snapshot.serviceUntil === null ? words.serviceDate : words.servicePeriod}</dt>
              <dd>
                {date(snapshot.serviceFrom, locale)}
                {snapshot.serviceUntil !== null && ` – ${date(snapshot.serviceUntil, locale)}`}
              </dd>
            </>
          )}
          {snapshot.dueDate !== null && (
            <>
              <dt>{words.dueDate}</dt>
              <dd>{date(snapshot.dueDate, locale)}</dd>
            </>
          )}
          {snapshot.validUntil !== null && snapshot.kind === 'quote' && (
            <>
              <dt>{words.validUntil}</dt>
              <dd>{date(snapshot.validUntil, locale)}</dd>
            </>
          )}
        </dl>
      </section>

      <Title className="doc-title">
        {words[snapshot.kind]}
        {snapshot.number !== null && ` ${snapshot.number}`}
      </Title>
      {draft && <p className="doc-draft">{words.draftNote}</p>}
      {snapshot.corrects !== null && (
        <p className="doc-corrects">
          {words.corrects} {snapshot.corrects.number} {words.of}{' '}
          {date(snapshot.corrects.issueDate, locale)}
        </p>
      )}

      <table className="doc-lines">
        <thead>
          <tr>
            <th scope="col">{words.description}</th>
            <th scope="col" className="doc-number">
              {words.quantity}
            </th>
            <th scope="col" className="doc-number">
              {words.unitPrice}
            </th>
            {anyLineDiscount && (
              <th scope="col" className="doc-number">
                {words.lineDiscount}
              </th>
            )}
            {charged && (
              <th scope="col" className="doc-number">
                {words.vat}
              </th>
            )}
            <th scope="col" className="doc-number">
              {words.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {snapshot.lines.map((line, index) => (
            <tr key={index}>
              <td>{line.description}</td>
              <td className="doc-number">{quantity(line.quantityMilli, locale)}</td>
              <td className="doc-number">{money(line.unitPriceMinor)}</td>
              {anyLineDiscount && (
                <td className="doc-number">
                  {line.discountMinor > 0 ? `− ${money(line.discountMinor)}` : ''}
                </td>
              )}
              {charged && <td className="doc-number">{percent(line.rateBp, locale)}</td>}
              <td className="doc-number">{money(line.amountMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table className="doc-totals">
        <tbody>
          {snapshot.discountMinor > 0 && (
            <tr>
              <th scope="row">{words.discount}</th>
              <td className="doc-number">− {money(snapshot.discountMinor)}</td>
            </tr>
          )}
          {snapshot.rates.map((rate) => (
            <tr key={rate.rateBp} className="doc-rate">
              <th scope="row">
                {words.net} {charged ? percent(rate.rateBp, locale) : ''}
              </th>
              <td className="doc-number">{money(rate.netMinor)}</td>
            </tr>
          ))}
          {charged &&
            snapshot.rates.map((rate) => (
              <tr key={`tax-${String(rate.rateBp)}`} className="doc-rate">
                <th scope="row">
                  {words.vat} {percent(rate.rateBp, locale)}
                </th>
                <td className="doc-number">{money(rate.taxMinor)}</td>
              </tr>
            ))}
          <tr className="doc-gross">
            <th scope="row">{words.gross}</th>
            <td className="doc-number">{money(snapshot.grossMinor)}</td>
          </tr>
        </tbody>
      </table>
      {charged && (
        <p className="doc-small">
          {snapshot.pricesIncludeTax ? words.pricesInclude : words.pricesExclude}
        </p>
      )}

      {snapshot.taxNote !== null && <p className="doc-tax-note">{snapshot.taxNote}</p>}
      {snapshot.note !== null && <p className="doc-note">{snapshot.note}</p>}

      {snapshot.payment !== null && (
        <section className="doc-payment">
          <p>{words.payTo}</p>
          <dl className="doc-facts">
            <dt>{words.accountHolder}</dt>
            <dd>{snapshot.payment.accountHolder}</dd>
            <dt>{words.iban}</dt>
            <dd>{ibanForPrint(snapshot.payment.iban)}</dd>
            {snapshot.payment.bic !== null && (
              <>
                <dt>{words.bic}</dt>
                <dd>{snapshot.payment.bic}</dd>
              </>
            )}
            {snapshot.number !== null && (
              <>
                <dt>{words.reference}</dt>
                <dd>{snapshot.number}</dd>
              </>
            )}
          </dl>
        </section>
      )}
    </article>
  );
}
