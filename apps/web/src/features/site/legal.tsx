'use client';

import type { LegalProfile } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeLegalAction, type LegalForm } from './legal-actions.ts';

const FIELDS = [
  { key: 'businessName', required: true },
  { key: 'representative', required: true },
  { key: 'street', required: true },
  { key: 'postcode', required: true },
  { key: 'city', required: true },
  { key: 'country', required: true },
  { key: 'email', required: true },
  { key: 'phone', required: false },
  { key: 'vatId', required: false },
  { key: 'registerNumber', required: false },
  { key: 'registerCourt', required: false },
  { key: 'gisaNumber', required: false },
  { key: 'trade', required: true },
  { key: 'tradeAuthority', required: true },
  { key: 'chamber', required: false },
  { key: 'editorialLine', required: true },
] as const;

const fromProfile = (profile: LegalProfile | null, analyticsId: string | null): LegalForm => ({
  businessName: profile?.businessName ?? '',
  representative: profile?.representative ?? '',
  street: profile?.street ?? '',
  postcode: profile?.postcode ?? '',
  city: profile?.city ?? '',
  country: profile?.country ?? '',
  email: profile?.email ?? '',
  phone: profile?.phone ?? '',
  vatId: profile?.vatId ?? '',
  registerNumber: profile?.registerNumber ?? '',
  registerCourt: profile?.registerCourt ?? '',
  gisaNumber: profile?.gisaNumber ?? '',
  trade: profile?.trade ?? '',
  tradeAuthority: profile?.tradeAuthority ?? '',
  chamber: profile?.chamber ?? '',
  editorialLine: profile?.editorialLine ?? '',
  analyticsId: analyticsId ?? '',
});

interface Props {
  slug: string;
  profile: LegalProfile | null;
  analyticsId: string | null;
  mayPublish: boolean;
}

/**
 * What the site says about who runs it (plan decision 9), and the studio's own
 * analytics ID. The imprint and the privacy policy are made from these facts;
 * changing them changes what every visitor sees, so a person approves it.
 */
export function LegalSettings({ slug, profile, analyticsId, mayPublish }: Props) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [form, setForm] = useState<LegalForm>(() => fromProfile(profile, analyticsId));
  const [problems, setProblems] = useState<Record<string, string>>({});

  const set = (key: keyof LegalForm, value: string): void => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const field = (key: keyof LegalForm, required: boolean) => {
    const id = `legal-${key}`;
    // Not every field has a hint, so the key is looked up without the compile-time check.
    const loose = t as unknown as { (key: string): string; has(key: string): boolean };
    const hintKey = `site.legal.hints.${key}`;
    const hint = loose.has(hintKey) ? loose(hintKey) : undefined;
    const error = fieldText(t, problems[key]);
    const label = t(`site.legal.fields.${key}`);
    return (
      <Field
        key={key}
        id={id}
        label={required ? label : t('site.legal.optional', { label })}
        hint={hint}
        error={error}
      >
        <Input
          id={id}
          value={form[key]}
          disabled={!mayPublish}
          onChange={(event) => {
            set(key, event.target.value);
          }}
          aria-invalid={error !== undefined}
          aria-describedby={fieldDescription(id, hint, error)}
        />
      </Field>
    );
  };

  const facts = flow.proposal?.facts ?? {};
  return (
    <form
      className="grid gap-6"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setProblems({});
        flow.propose(async () => {
          const result = await proposeLegalAction(slug, form);
          if (result.status === 'error' && result.fields !== undefined) {
            // The command names a field by its place in the profile: `profile.email` is `email` here.
            setProblems(
              Object.fromEntries(
                Object.entries(result.fields).map(([name, code]) => [
                  name.replace(/^profile\./, ''),
                  code,
                ]),
              ),
            );
          }
          return result;
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(({ key, required }) => field(key, required))}
      </div>
      <div className="grid gap-4 border-t pt-6">
        <h2 className="text-lg font-semibold">{t('site.legal.analyticsHeading')}</h2>
        <p className="text-sm text-muted-foreground">{t('site.legal.analyticsLead')}</p>
        {field('analyticsId', false)}
      </div>
      {flow.errorCode !== undefined && flow.proposal === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      {mayPublish && (
        <Button type="submit" className="justify-self-start" disabled={flow.pending}>
          {t('site.legal.continue')}
        </Button>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.legal.confirm.title')}
        description={t('site.legal.confirm.description')}
        facts={[
          { label: t('site.legal.fields.businessName'), value: facts.business ?? '' },
          {
            label: t('site.legal.fields.analyticsId'),
            value:
              (facts.analyticsId ?? '') === ''
                ? t('site.legal.confirm.none')
                : (facts.analyticsId ?? ''),
          },
        ]}
        confirmLabel={t('site.legal.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('site.legal.saved'));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </form>
  );
}
