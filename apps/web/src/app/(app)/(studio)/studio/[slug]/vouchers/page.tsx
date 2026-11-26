import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { VoucherCoupons } from '@/features/vouchers/coupons.tsx';
import { VoucherProducts } from '@/features/vouchers/products.tsx';
import { SoldVouchers } from '@/features/vouchers/sold.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('vouchers.page.title') };
}

/** What the studio sells as vouchers, its coupons, and the vouchers sold (ADR 0052). */
export default async function VouchersPage({ params }: PageProps<'/studio/[slug]/vouchers'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  const kernel = getKernel();
  const [products, coupons, sold, studio] = await Promise.all([
    kernel.run(commands.voucherProduct.list, { removed: false }, actor),
    kernel.run(commands.coupon.list, {}, actor),
    kernel.run(commands.voucher.list, {}, actor),
    kernel.run(commands.studio.get, {}, actor),
  ]);
  if (
    products.status !== 'done' ||
    coupons.status !== 'done' ||
    sold.status !== 'done' ||
    studio.status !== 'done'
  ) {
    notFound();
  }
  const t = await getTranslations();
  const mayEdit = roleCan(membership.role, 'vouchers:edit');
  const currency = studio.output.currency;
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('vouchers.page.heading')}</h1>
        <p className="text-muted-foreground">{t('vouchers.page.intro')}</p>
      </div>
      <Card>
        <CardContent className="grid gap-8 pt-6">
          <VoucherProducts
            slug={slug}
            products={products.output.products}
            currency={currency}
            mayEdit={mayEdit}
          />
          <VoucherCoupons
            slug={slug}
            coupons={coupons.output.coupons}
            currency={currency}
            mayEdit={mayEdit}
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6">
          <SoldVouchers
            slug={slug}
            vouchers={sold.output.vouchers}
            mayRefund={roleCan(membership.role, 'payments:refund')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
