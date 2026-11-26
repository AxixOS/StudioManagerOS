/** The invoicing rows of a fixture studio: settings, one issued invoice with its line, a payment, its PDF and a reminder. */
import { queries, type StudioTx } from '../src/index.ts';
import { fixtureVouchers } from './fixture-vouchers.ts';

export async function fixtureInvoice(
  tx: StudioTx,
  f: { studioId: string; slug: string; clientId: string; ownerId: string; now: Date },
): Promise<void> {
  await queries.invoicing.saveInvoiceSettings(
    tx,
    f.studioId,
    {
      country: 'AT',
      taxMode: 'standard',
      pricesIncludeTax: true,
      paymentTermsDays: 14,
      accountHolder: `Fixture ${f.slug}`,
      iban: 'AT611904300234573201',
      bic: null,
    },
    f.now,
  );
  const invoice = await queries.invoicing.insertDocument(tx, {
    studioId: f.studioId,
    kind: 'invoice',
    appointmentId: null,
    correctsId: null,
    fromQuoteId: null,
    clientId: f.clientId,
    locale: 'de',
    currency: 'EUR',
    taxMode: 'standard',
    pricesIncludeTax: true,
    discountMinor: 0,
    showCompany: true,
    serviceFrom: '2026-11-01',
    serviceUntil: null,
    validUntil: null,
    note: `internal fixture note of ${f.slug}`,
    grossMinor: 18_000,
    now: f.now,
  });
  await queries.invoicing.replaceLines(tx, f.studioId, invoice.id, [
    {
      description: `Fixture line of ${f.slug}`,
      quantityMilli: 1000,
      unitPriceMinor: 18_000,
      rateBp: 2000,
      discountMinor: 0,
    },
  ]);
  const sequence = await queries.invoicing.nextSequence(tx, f.studioId, 'invoice', 2026);
  await queries.invoicing.markIssued(tx, invoice.id, {
    number: `2026-${String(sequence).padStart(4, '0')}`,
    issuedAt: f.now,
    issuedBy: f.ownerId,
    issueDate: '2026-11-02',
    dueDate: '2026-11-16',
    snapshot: { fixture: f.slug },
    grossMinor: 18_000,
  });
  await queries.invoicing.insertPayment(tx, {
    studioId: f.studioId,
    documentId: invoice.id,
    amountMinor: 5_000,
    currency: 'EUR',
    source: 'manual',
    method: 'fixture transfer',
    reference: null,
    receivedOn: '2026-11-10',
    recordedBy: f.ownerId,
  });
  await queries.invoicing.recordDocumentFile(tx, {
    studioId: f.studioId,
    documentId: invoice.id,
    storageKey: `documents/${f.studioId}/${invoice.id}.pdf`,
    sha256: 'a'.repeat(64),
    sizeBytes: 1,
    madeAt: f.now,
  });
  await queries.invoicing.recordReminder(tx, {
    studioId: f.studioId,
    documentId: invoice.id,
    stage: 0,
    balanceMinor: 13_000,
    sentAt: f.now,
  });
  await fixturePayments(tx, { ...f, invoiceId: invoice.id });
  await fixtureVouchers(tx, { ...f, invoiceId: invoice.id });
}

/** A connected Stripe account, a paid checkout with its event and payment, a refund and a link (ADR 0051). */
async function fixturePayments(
  tx: StudioTx,
  f: { studioId: string; slug: string; ownerId: string; invoiceId: string; now: Date },
): Promise<void> {
  await queries.payments.requestOnboardingLink(tx, {
    studioId: f.studioId,
    connectedBy: f.ownerId,
    now: f.now,
  });
  await queries.payments.recordStripeAccountId(tx, `acct_fixture_${f.slug}`, f.now);
  const checkout = await queries.payments.insertCheckout(tx, {
    studioId: f.studioId,
    documentId: f.invoiceId,
    amountMinor: 13_000,
    currency: 'EUR',
    balanceVersion: 1,
    sealedReturn: `sealed-${f.slug}`,
  });
  const session = `cs_fixture_${f.slug}`;
  await queries.payments.recordCheckoutSession(
    tx,
    checkout.id,
    { sessionId: session, url: `https://checkout.invalid/${f.slug}`, expiresAt: f.now },
    f.now,
  );
  await queries.payments.insertStripeEvent(tx, {
    studioId: f.studioId,
    accountId: `acct_fixture_${f.slug}`,
    eventId: `evt_fixture_${f.slug}`,
    type: 'checkout.session.completed',
    facts: { sessionId: session },
  });
  const payment = await queries.invoicing.insertPayment(tx, {
    studioId: f.studioId,
    documentId: f.invoiceId,
    amountMinor: 13_000,
    currency: 'EUR',
    source: 'stripe',
    method: 'card',
    reference: session,
    receivedOn: '2026-11-12',
    recordedBy: 'stripe',
  });
  await queries.payments.setCheckoutStatus(
    tx,
    checkout.id,
    { status: 'paid', paymentId: payment.id, paymentIntentId: `pi_fixture_${f.slug}` },
    f.now,
  );
  await queries.payments.insertRefund(tx, {
    studioId: f.studioId,
    paymentId: payment.id,
    documentId: f.invoiceId,
    amountMinor: 1_000,
    currency: 'EUR',
    approvalId: checkout.id,
    requestedBy: f.ownerId,
  });
  const share = await queries.shares.startShare(tx, {
    studioId: f.studioId,
    documentId: f.invoiceId,
    approvalId: checkout.id,
  });
  await queries.shares.setShareToken(tx, share.id, `fixture-token-hash-${f.slug}`);
}
