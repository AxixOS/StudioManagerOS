'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { approveProposalAction, dismissProposalAction } from '@/features/shell/proposal-actions.ts';

export interface ProposalCardView {
  id: string;
  command: string;
  status: 'pending' | 'executed' | 'dismissed' | 'failed' | 'expired';
  facts: { key: string; value: string }[];
}

const MONEY = /^(-?\d+) ([A-Z]{3})$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** A fact as a person reads it: an amount in its currency, a moment on the studio's clock. */
function shown(value: string, locale: string, timeZone: string): string {
  const money = MONEY.exec(value);
  if (money !== null) {
    return formatMoney(Number(money[1]), money[2] ?? 'EUR', locale, { cents: 'always' });
  }
  if (MOMENT.test(value)) {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(new Date(value));
  }
  return value;
}

/**
 * What the assistant proposed, as a card in the chat (ADR 0056): the same facts
 * the admin's own confirmation shows, approved or dismissed here by the person,
 * never by the assistant. A card that was decided says how.
 */
export function ProposalCard({
  slug,
  proposal,
  timeZone,
  mine,
}: {
  slug: string;
  proposal: ProposalCardView;
  timeZone: string;
  /** Only the person whose conversation it is decides from here; the owner's history only reads. */
  mine: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorCode, setErrorCode] = useState<string>();
  const what = proposalName(t, proposal.command);
  const facts = proposal.facts.filter((fact) => fact.value !== '');

  const decide = (approve: boolean) => {
    startTransition(async () => {
      const result = approve
        ? await approveProposalAction(slug, proposal.id)
        : await dismissProposalAction(slug, proposal.id);
      if (result.status === 'error') {
        setErrorCode(result.code ?? 'unexpected');
        return;
      }
      setErrorCode(undefined);
      toast.done(approve ? t('assistant.card.approved') : t('assistant.card.dismissed'));
      router.refresh();
    });
  };

  return (
    <section
      aria-label={t('assistant.card.label', { what })}
      className="grid gap-3 rounded-lg border bg-card p-4 text-sm"
    >
      <p className="font-medium">{t('assistant.card.title', { what })}</p>
      {facts.length > 0 && (
        <dl className="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-4">
          {facts.map((fact) => (
            <div key={fact.key} className="contents">
              <dt className="text-muted-foreground">
                {t.has(`assistant.facts.${fact.key}` as never)
                  ? t(`assistant.facts.${fact.key}` as never)
                  : fact.key}
              </dt>
              <dd className="break-words">
                {t.has(`assistant.values.${fact.key}-${fact.value}` as never)
                  ? t(`assistant.values.${fact.key}-${fact.value}` as never)
                  : shown(fact.value, locale, timeZone)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p role="status" className="text-muted-foreground">
        {t(`assistant.card.status.${proposal.status}`)}
      </p>
      {proposal.status === 'pending' && mine && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              decide(true);
            }}
          >
            {t('assistant.card.approve')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              decide(false);
            }}
          >
            {t('assistant.card.dismiss')}
          </Button>
        </div>
      )}
      {errorCode !== undefined && (
        <p role="alert" className="font-medium text-destructive">
          {errorText(t, errorCode)}
        </p>
      )}
    </section>
  );
}

type Translate = ReturnType<typeof useTranslations>;

/** A command as the person reads it, by its tool name; a command without a name keeps its own. */
export function proposalName(t: Translate, command: string): string {
  const key = `assistant.commands.${command.replace('.', '_')}`;
  return t.has(key as never) ? t(key as never) : command;
}
