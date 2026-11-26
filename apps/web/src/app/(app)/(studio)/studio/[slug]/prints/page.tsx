import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { formatMoney } from '@studio/core/money';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { AddPrint, ConnectLab, PrintList } from '@/features/prints/shop.tsx';
import { PrintOrders, PrintTermsForm } from '@/features/prints/terms-orders.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('prints.page.title') };
}

/** The print shop (ADR 0055): the lab account, the prints at the studio's prices, its terms, its orders. */
export default async function PrintsPage({ params }: PageProps<'/studio/[slug]/prints'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const [shop, orders] = await Promise.all([
    kernel.run(commands.print.shopAdmin, {}, actor),
    kernel.run(commands.print.orders, {}, actor),
  ]);
  if (shop.status !== 'done' || orders.status !== 'done') notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const usd = (minor: number) => formatMoney(minor, 'USD', 'en-US', { cents: 'always' });
  const view = shop.output;
  const mayEdit = roleCan(membership.role, 'prints:edit');
  const mayConnect = roleCan(membership.role, 'prints:connect');
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('prints.page.heading')}</h1>
        <p className="text-muted-foreground">{t('prints.page.intro')}</p>
      </div>
      {!view.currencyFits && (
        <p role="status" className="rounded-lg border p-4 text-sm">
          {t('prints.page.notUsd', { currency: view.currency })}
        </p>
      )}
      {view.currencyFits && (
        <>
          <Card>
            <CardContent className="grid gap-4 pt-6">
              <h2 className="text-xl font-semibold">{t('prints.connect.heading')}</h2>
              {mayConnect ? (
                <ConnectLab
                  slug={slug}
                  status={view.account?.status ?? null}
                  failure={view.account?.failure ?? null}
                />
              ) : (
                <p className="text-sm">
                  {view.account?.status === 'connected'
                    ? t('prints.connect.connected')
                    : t('prints.connect.none')}
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="grid gap-4 pt-6">
              <h2 className="text-xl font-semibold">{t('prints.list.heading')}</h2>
              {mayEdit && <AddPrint slug={slug} catalogue={view.catalogue} />}
              <PrintList
                slug={slug}
                prints={view.products.map((product) => ({
                  id: product.id,
                  name: product.name,
                  sizeLabel: product.sizeLabel,
                  priceMinor: product.priceMinor,
                  labPrice: product.labPriceMinor === null ? null : usd(product.labPriceMinor),
                  suggested: product.suggestedMinor === null ? null : usd(product.suggestedMinor),
                  onSale: product.onSale,
                }))}
              />
            </CardContent>
          </Card>
          {mayEdit && (
            <Card>
              <CardContent className="grid gap-4 pt-6">
                <h2 className="text-xl font-semibold">{t('prints.terms.heading')}</h2>
                <PrintTermsForm slug={slug} terms={view.settings} />
              </CardContent>
            </Card>
          )}
        </>
      )}
      <Card>
        <CardContent className="grid gap-4 pt-6">
          <h2 className="text-xl font-semibold">{t('prints.orders.heading')}</h2>
          <PrintOrders
            slug={slug}
            orders={orders.output.map((order) => ({
              id: order.id,
              when: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                new Date(order.createdAt),
              ),
              what: `${String(order.quantity)} × ${order.name} ${order.sizeLabel}`,
              total: formatMoney(order.totalMinor, order.currency, 'en-US', { cents: 'always' }),
              shipTo: order.shipTo,
              status: t(`prints.status.${order.status}`),
              tracking:
                order.trackingNumber === null
                  ? null
                  : {
                      label: t('prints.orders.tracking', {
                        carrier: order.carrier ?? '',
                        number: order.trackingNumber,
                      }),
                      url: order.trackingUrl,
                    },
              failed: order.status === 'failed' && roleCan(membership.role, 'prints:retry'),
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
