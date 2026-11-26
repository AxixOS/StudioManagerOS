'use client';

import type { AssetDto } from '@studio/core';
import type { Footer } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import {
  EditorProvider,
  type EditorSurroundings,
  type Json,
  type LinkTarget,
} from './editor/context.tsx';
import { FormattedField } from './editor/formatted-field.tsx';
import { proposeFooterAction } from './footer-actions.ts';

const NO_PICTURES = new Map<string, AssetDto>();
const NO_PROBLEMS = new Map<string, string>();

/** Formatted text with something in it: an empty editor still hands back one empty paragraph. */
const hasWords = (value: Json | undefined): boolean =>
  JSON.stringify(value ?? null).includes('"text":"');

/**
 * One language's footer: the editor's own formatted field, outside the page
 * editor. It writes to this form and nowhere else.
 */
function FooterLanguage({
  slug,
  locale,
  initial,
  links,
  mayPublish,
}: {
  slug: string;
  locale: 'de' | 'en';
  initial: Json | undefined;
  links: readonly LinkTarget[];
  mayPublish: boolean;
}) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [value, setValue] = useState<Json | undefined>(initial);
  const surroundings = useMemo<EditorSurroundings>(
    () => ({
      slug,
      update: (_path, change) => {
        setValue((current) => change(current));
      },
      problems: NO_PROBLEMS,
      pictures: NO_PICTURES,
      mediaUrl: '',
      links,
      anchors: [],
      currency: 'EUR',
      refreshPictures: () => undefined,
    }),
    [slug, links],
  );
  const language = t(`site.footer.languages.${locale}`);
  const facts = flow.proposal?.facts ?? {};

  return (
    <form
      className="grid gap-3 border-t pt-6"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        flow.propose(() => proposeFooterAction(slug, locale, hasWords(value) ? value : null));
      }}
    >
      <h2 className="text-lg font-semibold">{language}</h2>
      <EditorProvider value={surroundings}>
        <FormattedField
          value={initial}
          place={{ path: [], id: `footer-${locale}` }}
          label={t('site.footer.field', { language })}
          hint={t('site.footer.hint')}
          headings
        />
      </EditorProvider>
      {flow.errorCode !== undefined && flow.proposal === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, flow.errorCode)}
        </p>
      )}
      {mayPublish && (
        <Button type="submit" className="justify-self-start" disabled={flow.pending}>
          {t('site.footer.continue', { language })}
        </Button>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.footer.confirm.title', { language })}
        description={t('site.footer.confirm.description')}
        facts={[{ label: t('site.footer.confirm.words'), value: facts.words ?? '0' }]}
        confirmLabel={t('site.footer.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('site.footer.saved'));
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

/** What the foot of every page says, in each language the site has (ADR 0062). */
export function FooterSettings({
  slug,
  footer,
  locales,
  links,
  mayPublish,
}: {
  slug: string;
  footer: Footer;
  locales: readonly ('de' | 'en')[];
  links: readonly LinkTarget[];
  mayPublish: boolean;
}) {
  return (
    <div className="grid gap-6">
      {locales.map((locale) => (
        <FooterLanguage
          key={locale}
          slug={slug}
          locale={locale}
          initial={footer[locale] as Json | undefined}
          links={links}
          mayPublish={mayPublish}
        />
      ))}
    </div>
  );
}
