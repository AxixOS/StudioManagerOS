import { commands } from '@studio/core';
import { roleCan } from '@studio/core/auth';
import { CONSENT, tokenOf } from '@studio/core/contracts';
import { Card, CardContent } from '@studio/ui/card';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ContractEditor } from '@/features/contracts/contract-editor.tsx';
import { ContractPreview } from '@/features/contracts/contract-preview.tsx';
import { Countersign } from '@/features/contracts/countersign.tsx';
import { getKernel } from '@/server/kernel.ts';
import { requireMember } from '@/server/session.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('contracts.page.title') };
}

/**
 * One contract (ADR 0058): while a draft, its editor, what keeps it from being
 * sent, and its preview; once sent, what it says, who signed it, the
 * countersignature, and the executed PDF with its SHA-256.
 */
export default async function ContractPage({
  params,
}: PageProps<'/studio/[slug]/contracts/[contractId]'>) {
  const { slug, contractId } = await params;
  if (!UUID.test(contractId)) notFound();
  const { actor, membership } = await requireMember(slug);
  const viewed = await getKernel().run(commands.contract.view, { id: contractId }, actor);
  if (viewed.status !== 'done') notFound();
  const contract = viewed.output;
  const t = await getTranslations();
  const locale = await getLocale();
  const draft = contract.status === 'draft';
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: contract.timeZone }).format(
      new Date(iso),
    );
  return (
    <div className="grid min-w-0 gap-6">
      <div className="grid gap-2">
        <p className="text-sm">
          <Link href={`/studio/${slug}/contracts`} className="underline">
            {t('contracts.page.heading')}
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{contract.title}</h1>
        <p className="text-muted-foreground">
          <Link href={`/studio/${slug}/clients/${contract.client.id}`} className="underline">
            {contract.client.name}
          </Link>
          {' · '}
          <span role="status">{t(`contracts.status.${contract.status}`)}</span>
          {contract.openUntil !== null &&
            contract.status === 'sent' &&
            ` · ${t('contracts.detail.until', { day: day(contract.openUntil) })}`}
        </p>
      </div>
      {contract.starter !== null && contract.starterWording === 'draft' && (
        <p
          role="note"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm"
        >
          {t('contracts.templates.draftWording')}
        </p>
      )}
      {draft && contract.problems.length > 0 && (
        <Card>
          <CardContent className="grid gap-2 pt-6">
            <h2 className="text-lg font-semibold">{t('contracts.editor.problems')}</h2>
            <ul className="grid list-disc gap-1 pl-5 text-sm">
              {contract.problems.map((problem) => (
                <li
                  key={
                    problem.code === 'missing-field'
                      ? problem.key
                      : problem.code === 'unknown-field'
                        ? problem.token
                        : problem.code
                  }
                >
                  {problem.code === 'missing-field'
                    ? t('contracts.editor.problemMissing', {
                        field: t(`contracts.fields.${problem.key}`),
                        token: tokenOf(problem.key),
                      })
                    : problem.code === 'unknown-field'
                      ? t('contracts.editor.problemUnknown', { token: `[${problem.token}]` })
                      : t('contracts.editor.problemEmpty')}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {draft && (
        <Card>
          <CardContent className="pt-6">
            <ContractEditor
              slug={slug}
              contract={{
                id: contract.id,
                title: contract.title,
                body: contract.body,
                appointmentId: contract.appointmentId,
              }}
              fields={contract.fields}
              mayEdit={roleCan(membership.role, 'contracts:edit')}
              maySend={roleCan(membership.role, 'contracts:send')}
              sendable={contract.problems.length === 0}
            />
          </CardContent>
        </Card>
      )}
      {contract.status === 'declined' && (
        <p className="text-sm">
          {contract.declineReason === null
            ? t('contracts.detail.declined')
            : t('contracts.detail.declinedBecause', { reason: contract.declineReason })}
        </p>
      )}
      {contract.status === 'signed' && roleCan(membership.role, 'contracts:countersign') && (
        <Card>
          <CardContent className="grid gap-3 pt-6">
            <h2 className="text-lg font-semibold">{t('contracts.countersign.heading')}</h2>
            <p className="text-sm text-muted-foreground">{t('contracts.countersign.intro')}</p>
            <Countersign
              slug={slug}
              contractId={contract.id}
              consent={CONSENT[contract.locale]}
              name=""
            />
          </CardContent>
        </Card>
      )}
      {contract.file !== null && (
        <Card>
          <CardContent className="grid gap-2 pt-6 text-sm">
            <a
              href={`/studio/${slug}/contracts/${contract.id}/pdf`}
              className="font-medium underline"
            >
              {t('contracts.detail.download')}
            </a>
            <p className="min-w-0">
              {t('contracts.detail.pdfHash')}{' '}
              <code className="break-all" data-testid="pdf-hash">
                {contract.file.sha256}
              </code>
            </p>
          </CardContent>
        </Card>
      )}
      {contract.status === 'executed' && contract.file === null && (
        <p className="text-sm text-muted-foreground" role="status">
          {t('contracts.detail.printing')}
        </p>
      )}
      <ContractPreview
        label={draft ? t('contracts.detail.preview') : t('contracts.detail.sent')}
        contract={{
          locale: contract.locale,
          title: contract.title,
          studioName: contract.studioName,
          blocks: contract.blocks,
          contentHash: contract.contentHash,
          timeZone: contract.timeZone,
          sentAt: contract.sentAt,
          executedAt: contract.executedAt,
          signatures: contract.signatures,
        }}
      />
    </div>
  );
}
