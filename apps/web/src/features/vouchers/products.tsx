'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { removeVoucherProductAction } from './actions.ts';
import { ProductDialog, type ProductRow } from './product-dialog.tsx';

/** What the studio sells as vouchers: each product with its price or amounts, and whether it is on sale. */
export function VoucherProducts({
  slug,
  products,
  currency,
  mayEdit,
}: {
  slug: string;
  products: readonly ProductRow[];
  currency: string;
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [editing, setEditing] = useState<ProductRow | null>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const money = (minor: number, of: string) => formatMoney(minor, of, locale, { cents: 'always' });

  const remove = (product: ProductRow, removed: boolean) => {
    startTransition(async () => {
      const result = await removeVoucherProductAction(slug, product.id, removed);
      if (result.status === 'error') {
        setError(errorText(t, result.code));
        return;
      }
      if (removed) {
        toast.undoable(t('vouchers.product.removed'), {
          label: t('shell.actions.undo'),
          run: () => {
            remove(product, false);
          },
        });
      } else {
        toast.done(t('vouchers.product.restored'));
      }
      router.refresh();
    });
  };

  return (
    <section className="grid gap-3" aria-labelledby="voucher-products-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="voucher-products-heading" className="text-lg font-medium">
          {t('vouchers.product.heading')}
        </h2>
        {mayEdit && (
          <Button
            type="button"
            onClick={() => {
              setEditing(null);
            }}
          >
            {t('vouchers.product.add')}
          </Button>
        )}
      </div>
      {products.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('vouchers.product.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {products.map((product) => (
            <li
              key={product.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            >
              <div className="grid min-w-0 gap-1">
                <span className="font-medium">{product.name}</span>
                <span className="text-sm text-muted-foreground">
                  {product.priceMinor !== null
                    ? money(product.priceMinor, product.currency)
                    : (product.amounts ?? []).map((a) => money(a, product.currency)).join(' · ')}
                  {' · '}
                  {product.validityMonths === null
                    ? t('vouchers.product.noEnd')
                    : t('vouchers.product.months', { months: product.validityMonths })}
                  {' · '}
                  {product.onSale
                    ? t('vouchers.product.onSaleShort')
                    : t('vouchers.product.offSale')}
                </span>
              </div>
              {mayEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditing(product);
                    }}
                  >
                    {t('vouchers.product.edit')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      remove(product, true);
                    }}
                  >
                    {t('vouchers.product.remove')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {error !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {editing !== undefined && (
        <ProductDialog
          slug={slug}
          product={editing}
          currency={currency}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </section>
  );
}
