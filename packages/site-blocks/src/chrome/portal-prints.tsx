import type { ReactNode } from 'react';
import type { SiteTranslate } from '../translator.ts';
import { PortalPage, portalButton, portalInput, portalStatus } from './portal.tsx';
import type { ShownPicture } from './portal-gallery.tsx';

/**
 * Prints in the client portal (ADR 0055): the form that orders a print of a
 * photograph, and an order's own page. Prices are the studio's, written out
 * already; the form names a print, a quantity and a US address, nothing that
 * costs anything. One form, no script.
 */

export const PRINT_FIELDS = {
  product: 'product',
  quantity: 'quantity',
  name: 'name',
  addr1: 'addr1',
  addr2: 'addr2',
  city: 'city',
  state: 'state',
  zip: 'zip',
} as const;

export interface PrintFormView {
  title: string;
  picture: ShownPicture;
  products: { product: string; label: string }[];
  shipping: string;
  taxRate: string | null;
  values: Partial<Record<keyof typeof PRINT_FIELDS, string>>;
  /** Which fields are wrong, by name: the form keeps what was typed. */
  problems: Partial<Record<keyof typeof PRINT_FIELDS, true>>;
  closed: boolean;
}

function Field({
  name,
  label,
  view,
  t,
  autoComplete,
  inputMode,
}: {
  name: keyof typeof PRINT_FIELDS;
  label: string;
  view: PrintFormView;
  t: SiteTranslate;
  autoComplete?: string;
  inputMode?: 'numeric';
}): ReactNode {
  const wrong = view.problems[name] === true;
  // The label names the control and nothing else: wrapped around it, it would take in the problem's words too.
  return (
    <div>
      <label htmlFor={`print-${name}`} className="block text-base font-medium text-heading">
        {label}
      </label>
      <input
        id={`print-${name}`}
        name={PRINT_FIELDS[name]}
        defaultValue={view.values[name] ?? ''}
        autoComplete={autoComplete}
        inputMode={inputMode}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? `print-${name}-problem` : undefined}
        className={portalInput}
      />
      {wrong ? (
        <span id={`print-${name}-problem`} className="mt-2 block text-base font-medium text-ink">
          {t('portal.print.fieldProblem')}
        </span>
      ) : null}
    </div>
  );
}

export function PortalPrintForm({
  view,
  action,
  back,
  t,
}: {
  view: PrintFormView;
  action: string;
  back: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={t('portal.print.title')}>
      <p className="text-base text-ink">
        <a href={back} className="underline">
          {t('portal.gallery.back')}
        </a>
      </p>
      <img
        src={view.picture.src}
        srcSet={view.picture.srcSet}
        sizes="(min-width: 640px) 24rem, 100vw"
        width={view.picture.width}
        height={view.picture.height}
        alt={view.title}
        className="block h-auto w-full max-w-sm rounded-site editorial:rounded-none"
      />
      {view.closed ? (
        <p role="status" className={portalStatus}>
          {t('portal.print.closed')}
        </p>
      ) : (
        <form method="post" action={action} className="grid max-w-xl gap-4" noValidate>
          <input type="hidden" name="do" value="print" />
          <div>
            <label htmlFor="print-product" className="block text-base font-medium text-heading">
              {t('portal.print.product')}
            </label>
            <select
              id="print-product"
              name={PRINT_FIELDS.product}
              defaultValue={view.values.product ?? view.products[0]?.product}
              className={portalInput}
            >
              {view.products.map((product) => (
                <option key={product.product} value={product.product}>
                  {product.label}
                </option>
              ))}
            </select>
          </div>
          <Field
            name="quantity"
            label={t('portal.print.quantity')}
            view={view}
            t={t}
            inputMode="numeric"
          />
          <p className="text-base text-ink">
            {view.taxRate === null
              ? t('portal.print.terms', { shipping: view.shipping })
              : t('portal.print.termsWithTax', { shipping: view.shipping, rate: view.taxRate })}
          </p>
          <fieldset className="grid gap-4">
            <legend className="text-xl font-semibold">{t('portal.print.address')}</legend>
            <p className="text-base text-ink">{t('portal.print.usOnly')}</p>
            <Field
              name="name"
              label={t('portal.print.name')}
              view={view}
              t={t}
              autoComplete="name"
            />
            <Field
              name="addr1"
              label={t('portal.print.addr1')}
              view={view}
              t={t}
              autoComplete="address-line1"
            />
            <Field
              name="addr2"
              label={t('portal.print.addr2')}
              view={view}
              t={t}
              autoComplete="address-line2"
            />
            <Field
              name="city"
              label={t('portal.print.city')}
              view={view}
              t={t}
              autoComplete="address-level2"
            />
            <Field
              name="state"
              label={t('portal.print.state')}
              view={view}
              t={t}
              autoComplete="address-level1"
            />
            <Field
              name="zip"
              label={t('portal.print.zip')}
              view={view}
              t={t}
              autoComplete="postal-code"
              inputMode="numeric"
            />
          </fieldset>
          <div>
            <button type="submit" className={portalButton}>
              {t('portal.print.pay')}
            </button>
          </div>
        </form>
      )}
    </PortalPage>
  );
}

export type PrintOrderState =
  'preparing' | 'confirming' | 'failed' | 'paid' | 'placed' | 'accepted' | 'shipped' | 'problem';

export interface PrintOrderView {
  state: PrintOrderState;
  what: string;
  quantity: number;
  /** The amounts, written out already. `tax` is `null` where the studio charges none. */
  prints: string;
  shipping: string;
  tax: string | null;
  total: string;
  shipTo: string;
  tracking: { carrier: string; number: string; url: string | null } | null;
  galleryHref: string;
}

const STATE_KEY = {
  preparing: 'portal.printOrder.preparing',
  confirming: 'portal.printOrder.confirming',
  failed: 'portal.printOrder.failed',
  paid: 'portal.printOrder.paid',
  placed: 'portal.printOrder.placed',
  accepted: 'portal.printOrder.accepted',
  shipped: 'portal.printOrder.shipped',
  problem: 'portal.printOrder.problem',
} as const;

export function PortalPrintOrder({
  view,
  t,
}: {
  view: PrintOrderView;
  t: SiteTranslate;
}): ReactNode {
  const lines = [
    {
      label: t('portal.printOrder.prints', { quantity: view.quantity, what: view.what }),
      amount: view.prints,
    },
    { label: t('portal.printOrder.shipping'), amount: view.shipping },
    ...(view.tax === null ? [] : [{ label: t('portal.printOrder.tax'), amount: view.tax }]),
  ];
  const tracking =
    view.tracking === null
      ? null
      : t('portal.printOrder.tracking', {
          carrier: view.tracking.carrier,
          number: view.tracking.number,
        });
  return (
    <PortalPage heading={view.what}>
      <p role="status" className={portalStatus}>
        {t(STATE_KEY[view.state])}
      </p>
      {view.tracking === null || tracking === null ? null : (
        <p className="text-lg text-ink">
          {view.tracking.url === null ? (
            tracking
          ) : (
            <a href={view.tracking.url} className="underline">
              {tracking}
            </a>
          )}
        </p>
      )}
      <dl className="grid max-w-xl grid-cols-2 gap-2 text-base text-ink">
        {lines.map((line) => (
          <div key={line.label} className="contents">
            <dt>{line.label}</dt>
            <dd className="text-right">{line.amount}</dd>
          </div>
        ))}
        <dt className="font-semibold">{t('portal.printOrder.total')}</dt>
        <dd className="text-right font-semibold">{view.total}</dd>
      </dl>
      <p className="text-base text-ink">{t('portal.printOrder.shipTo', { to: view.shipTo })}</p>
      <p className="text-base text-ink">
        <a href={view.galleryHref} className="underline">
          {t('portal.gallery.back')}
        </a>
      </p>
    </PortalPage>
  );
}
