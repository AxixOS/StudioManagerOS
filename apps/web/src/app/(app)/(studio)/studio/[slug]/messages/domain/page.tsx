import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DomainForm } from '@/features/messages/domain-form.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('messages.domain.title') };
}

/** The studio's own domain to send email from (ADR 0059): the owner's. */
export default async function DomainPage({ params }: PageProps<'/studio/[slug]/messages/domain'>) {
  const { slug } = await params;
  const { actor, membership } = await requireMember(slug);
  if (!roleCan(membership.role, 'messages:domain')) notFound();
  const viewed = await getKernel().run(commands.message.domain, {}, actor);
  if (viewed.status !== 'done') notFound();
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/messages`} className="underline">
            {t('messages.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{t('messages.domain.heading')}</h1>
        <p className="text-muted-foreground">{t('messages.domain.intro')}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <DomainForm slug={slug} domain={viewed.output.domain} />
        </CardContent>
      </Card>
    </div>
  );
}
