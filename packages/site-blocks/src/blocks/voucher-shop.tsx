import type { BlockOf } from '@studio/core/site';
import { formatMoney } from '@studio/core/money';
import type { ReactNode } from 'react';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { SiteMessageKey } from '../translator.ts';
import type { BlockContext, VoucherShopContext, VoucherValues } from './context.ts';
import { FORM_FIELDS } from './form.tsx';

interface Props {
  block: BlockOf<'voucher-shop'>;
  context: BlockContext;
}

/** The names an order's fields are posted under, besides the block and the stamp. */
export const VOUCHER_FIELDS = {
  product: 'voucher-product',
  amount: 'voucher-amount',
  buyerName: 'buyer-name',
  buyerEmail: 'buyer-email',
  recipientName: 'recipient-name',
  recipientEmail: 'recipient-email',
  message: 'voucher-message',
  sendOn: 'send-on',
  coupon: 'coupon',
} as const satisfies Record<keyof VoucherValues | 'product', string>;

const input =
  'mt-2 block w-full rounded-site border border-line bg-ground px-4 py-3 text-base text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand editorial:rounded-none';
const label = 'block text-base font-medium text-heading';
const chip =
  'inline-flex min-h-11 cursor-pointer items-center rounded-site border border-line px-4 py-2 text-base text-ink has-checked:border-brand has-checked:bg-brand has-checked:text-on-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand editorial:rounded-none';

/** The words of a problem with a field, by its code: every key written out, so each is found. */
const PROBLEMS: Record<string, SiteMessageKey> = {
  name_missing: 'form.problems.name_missing',
  email_invalid: 'form.problems.email_invalid',
  amount_not_offered: 'vouchers.problems.amount',
  send_on_invalid: 'vouchers.problems.sendOn',
  coupon_unknown: 'vouchers.problems.coupon',
  coupon_inactive: 'vouchers.problems.coupon',
  coupon_not_yet: 'vouchers.problems.coupon',
  coupon_expired: 'vouchers.problems.couponExpired',
  coupon_used_up: 'vouchers.problems.couponUsedUp',
  coupon_not_for_product: 'vouchers.problems.couponProduct',
  coupon_currency: 'vouchers.problems.coupon',
};

type Field = Exclude<keyof VoucherValues, 'amount'>;
const FIELDS: readonly { field: Field; key: SiteMessageKey; type: string; required: boolean }[] = [
  { field: 'buyerName', key: 'vouchers.buyerName', type: 'text', required: true },
  { field: 'buyerEmail', key: 'vouchers.buyerEmail', type: 'email', required: true },
  { field: 'recipientName', key: 'vouchers.recipientName', type: 'text', required: false },
  { field: 'recipientEmail', key: 'vouchers.recipientEmail', type: 'email', required: false },
  { field: 'message', key: 'vouchers.message', type: 'textarea', required: false },
  { field: 'sendOn', key: 'vouchers.sendOn', type: 'date', required: false },
  { field: 'coupon', key: 'vouchers.coupon', type: 'text', required: false },
];

/**
 * The voucher shop (ADR 0052), with no script: the products on sale, each a
 * link that opens its form on the same page, and one plain form. The server
 * prices the order from the product and the coupon; the form only says what
 * was chosen. Without a shop context (the editor's preview), or while the
 * studio takes no cards, nothing is offered for sale.
 */
export function VoucherShop({ block, context }: Props): ReactNode {
  const { t, locale } = context;
  const shop: VoucherShopContext | undefined = context.vouchers;
  const products = shop?.payable === true ? shop.products : [];
  const chosen = products.find((product) => product.key === shop?.chosen);
  const returned = shop?.returned?.block === block.id ? shop.returned : undefined;
  const money = (minor: number, currency: string): string =>
    formatMoney(minor, currency, locale, { cents: 'always' });

  return (
    <Section id={block.id} type="voucher-shop">
      <SectionHeading heading={block.heading} intro={block.intro} />
      <div className="mx-auto grid max-w-3xl gap-8 editorial:mx-0">
        {shop === undefined || products.length === 0 ? (
          <p className="text-lg text-muted">{t('vouchers.nothing')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {products.map((product) => (
              <li key={product.key}>
                <a
                  href={`${shop.action}?voucher=${product.key}#${block.id}`}
                  aria-current={product.key === chosen?.key ? 'true' : undefined}
                  className="flex h-full flex-col rounded-site border border-line bg-card p-5 no-underline hover:border-brand aria-[current=true]:border-brand editorial:rounded-none"
                >
                  <span className="text-lg font-semibold text-heading">{product.name}</span>
                  <span className="mt-1 text-base text-muted">
                    {product.priceMinor !== null
                      ? money(product.priceMinor, product.currency)
                      : (product.amounts ?? []).map((a) => money(a, product.currency)).join(' · ')}
                    {' · '}
                    {product.validityMonths === null
                      ? t('vouchers.noEnd')
                      : t('vouchers.months', { months: product.validityMonths })}
                  </span>
                  {product.description !== null && (
                    <span className="mt-2 text-base text-ink">{product.description}</span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        )}

        {shop !== undefined && chosen !== undefined && (
          <form
            method="post"
            action={`${shop.action}?voucher=${chosen.key}#${block.id}`}
            className="grid gap-6"
          >
            <h3 className="text-xl font-semibold">{t('vouchers.order', { name: chosen.name })}</h3>
            {returned !== undefined && (
              <p
                role="alert"
                className="rounded-site border border-line bg-card p-4 text-base text-ink"
              >
                {t('form.problems.heading')}
              </p>
            )}
            <input type="hidden" name={FORM_FIELDS.block} value={block.id} />
            <input type="hidden" name={FORM_FIELDS.stamp} value={shop.stamp} />
            <input type="hidden" name={VOUCHER_FIELDS.product} value={chosen.key} />
            {chosen.kind === 'value' && (
              <fieldset className="grid gap-3">
                <legend className="mb-3 text-base font-medium text-heading">
                  {t('vouchers.amount')}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(chosen.amounts ?? []).map((amount, index) => (
                    <label key={amount} className={chip}>
                      <input
                        type="radio"
                        name={VOUCHER_FIELDS.amount}
                        value={String(amount)}
                        required
                        defaultChecked={
                          returned === undefined
                            ? index === 0
                            : returned.values.amount === String(amount)
                        }
                        className="sr-only"
                      />
                      {money(amount, chosen.currency)}
                    </label>
                  ))}
                </div>
                {returned?.problems.amount !== undefined && (
                  <p className="text-base font-medium text-ink">{t('vouchers.problems.amount')}</p>
                )}
              </fieldset>
            )}
            {FIELDS.map(({ field, key, type, required }) => {
              const id = `${block.id}-${field}`;
              const code = returned?.problems[field];
              const problemKey =
                code === undefined ? undefined : (PROBLEMS[code] ?? 'form.problems.heading');
              const shared = {
                id,
                name: VOUCHER_FIELDS[field],
                defaultValue: returned?.values[field] ?? '',
                className: input,
                required,
                'aria-invalid': problemKey === undefined ? undefined : true,
                'aria-describedby': problemKey === undefined ? undefined : `${id}-problem`,
              };
              return (
                <div key={field}>
                  <label htmlFor={id} className={label}>
                    {t(key)}
                    {!required && (
                      <span className="font-normal text-muted"> {t('form.optional')}</span>
                    )}
                  </label>
                  {type === 'textarea' ? (
                    <textarea rows={3} maxLength={500} {...shared} />
                  ) : (
                    <input
                      type={type}
                      maxLength={type === 'date' ? undefined : type === 'email' ? 254 : 120}
                      autoComplete={
                        field === 'buyerName' ? 'name' : field === 'buyerEmail' ? 'email' : 'off'
                      }
                      {...shared}
                    />
                  )}
                  {field === 'sendOn' && (
                    <p className="mt-2 text-base text-muted">{t('vouchers.sendOnHint')}</p>
                  )}
                  {problemKey !== undefined && (
                    <p id={`${id}-problem`} className="mt-2 text-base font-medium text-ink">
                      {t(problemKey)}
                    </p>
                  )}
                </div>
              );
            })}
            <p className="text-base text-muted">{t('vouchers.withdrawal')}</p>
            <div>
              <button
                type="submit"
                className="inline-flex min-h-12 items-center justify-center rounded-site bg-brand px-6 py-3 text-base font-semibold text-on-brand hover:bg-brand-strong editorial:rounded-none"
              >
                {t('vouchers.pay')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}
