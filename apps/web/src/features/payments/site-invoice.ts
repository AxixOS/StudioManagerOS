/**
 * A client's link to an invoice on the studio's own site (ADR 0051). The
 * site's one route hands the address here. Reading it shows the invoice;
 * pressing "Pay" records a checkout and comes back to wait for Stripe's page;
 * coming back from Stripe waits for the ledger to say it is paid. Every wait
 * is the page reloading itself, never a script, and nothing here writes but
 * the press.
 */
import { commands } from '@studio/core';
import { seal } from '@studio/core/booking';
import { isCommandError, type SiteVisitorActor } from '@studio/core/kernel';
import { formatMoney } from '@studio/core/money';
import { SHARE_PREFIX, SHARE_TOKEN } from '@studio/core/payments';
import type { PayState } from '@studio/site-blocks';
import { getEnv } from '@studio/config/env';
import { getKernel } from '@/server/kernel.ts';

/** What the site seals the client's way back in with. Only the jobs app opens it. */
const RETURN_PURPOSE = 'checkout-return';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The token of a client's link, if the address is one: `''` for a link that is not. */
export function invoiceTokenOf(address: string): string | undefined {
  if (!address.startsWith(SHARE_PREFIX)) return undefined;
  const token = address.slice(SHARE_PREFIX.length);
  return SHARE_TOKEN.test(token) ? token : '';
}

export type InvoiceView =
  | { kind: 'none' }
  /** Stripe's page is ready: the client goes there. */
  | { kind: 'away'; url: string }
  | {
      kind: 'invoice';
      state: PayState;
      number: string;
      balance: string;
      payable: boolean;
      snapshot: Awaited<ReturnType<typeof read>>['snapshot'];
      /** Seconds until the page reloads itself, while it waits. */
      refresh?: number;
    };

async function read(token: string, checkoutId: string | undefined, visitor: SiteVisitorActor) {
  const result = await getKernel().run(
    commands.invoice.shared,
    { token, ...(checkoutId === undefined ? {} : { checkoutId }) },
    visitor,
  );
  if (result.status !== 'done') throw new Error('Reading an invoice must not need approval.');
  return result.output;
}

/** What the link shows now, from `?checkout=` (on the way to Stripe) or `?paid=` (back from it). */
export async function invoiceView(
  url: URL,
  token: string,
  visitor: SiteVisitorActor,
): Promise<InvoiceView> {
  if (token === '') return { kind: 'none' };
  const going = url.searchParams.get('checkout');
  const back = url.searchParams.get('paid');
  const checkoutId = [going, back].find((id) => id !== null && ID.test(id)) ?? undefined;
  let shown;
  try {
    shown = await read(token, checkoutId, visitor);
  } catch (error) {
    if (isCommandError(error)) return { kind: 'none' };
    throw error;
  }
  const { snapshot, checkout } = shown;
  const base = {
    kind: 'invoice' as const,
    number: snapshot.number ?? '',
    balance: formatMoney(
      shown.balanceMinor,
      snapshot.currency,
      snapshot.locale === 'de' ? 'de-AT' : 'en-GB',
      { cents: 'always' },
    ),
    payable: shown.payable,
    snapshot,
  };
  if (shown.balanceMinor === 0) return { ...base, state: 'paid' };
  if (checkout !== null && going !== null) {
    if (checkout.url !== null) return { kind: 'away', url: checkout.url };
    if (checkout.status === 'requested') return { ...base, state: 'preparing', refresh: 1 };
    if (checkout.status === 'failed') return { ...base, state: 'failed' };
  }
  // Back from Stripe and not in the ledger yet: the webhook or the reconciliation brings it.
  if (checkout !== null && back !== null && checkout.status !== 'expired') {
    return { ...base, state: 'confirming', refresh: 2 };
  }
  return { ...base, state: 'open' };
}

/** "Pay" pressed: a checkout for the balance now, and back to the link to wait for Stripe's page. */
export async function payInvoice(
  token: string,
  origin: string,
  visitor: SiteVisitorActor,
): Promise<string> {
  const address = `${SHARE_PREFIX}${token}`;
  try {
    const result = await getKernel().run(
      commands.invoice.checkout,
      {
        token,
        sealedReturn: seal(getEnv().AUTH_SECRET, `${origin}${address}`, RETURN_PURPOSE),
      },
      visitor,
    );
    return result.status === 'done' ? `${address}?checkout=${result.output.checkoutId}` : address;
  } catch (error) {
    // Paid meanwhile, or the studio cannot take cards now: the link shows what is so.
    if (isCommandError(error)) return address;
    throw error;
  }
}
