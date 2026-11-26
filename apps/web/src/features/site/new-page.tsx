'use client';

import { slugify } from '@studio/core/slug';
import { PAGE_KINDS, type PageKind } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { createPageAction } from './page-admin-actions.ts';

type Locale = 'de' | 'en';
const LOCALES: readonly Locale[] = ['de', 'en'];

/**
 * An address for a page from its name: `/familien-shootings`. A page in the
 * site's second language sits under that language, and a blog post under the
 * blog. It is only a suggestion: the person can type any address they like.
 */
function suggested(kind: PageKind, locale: Locale, home: Locale, title: string): string {
  const name = slugify(title);
  if (name === '') return '';
  const under = `${locale === home ? '' : `/${locale}`}${kind === 'post' ? '/blog' : ''}`;
  return `${under}/${name}`;
}

/**
 * Adds a page: a page of the site, a landing page, or a blog post. All three
 * are written in the same editor from the same sections. The new page is a
 * draft with a name and nothing on it; the editor opens at once.
 */
export function NewPage({ slug, home }: { slug: string; home: Locale }) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<PageKind>('page');
  const [locale, setLocale] = useState<Locale>(home);
  const [title, setTitle] = useState('');
  // The address follows the name until the person types an address of their own.
  const [typedAddress, setTypedAddress] = useState<string>();
  const [inMenu, setInMenu] = useState(true);
  const address = typedAddress ?? suggested(kind, locale, home, title);

  const problem = (name: string): string | undefined =>
    state.status === 'error' ? fieldText(t, state.fields?.[name]) : undefined;
  const titleError = problem('title');
  const addressError = problem('address');
  const formError =
    state.status === 'error' && Object.keys(state.fields ?? {}).length === 0
      ? errorText(t, state.code)
      : undefined;
  const addressHint = t('site.pages.new.addressHint');

  const close = (): void => {
    setOpen(false);
    setState(idle);
    setTitle('');
    setTypedAddress(undefined);
    setKind('page');
    setLocale(home);
    setInMenu(true);
  };

  return (
    <>
      <Button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        {t('site.pages.new.open')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !pending) close();
        }}
      >
        <DialogContent>
          <DialogHeader
            title={t('site.pages.new.title')}
            description={t('site.pages.new.description')}
          />
          <form
            className="grid gap-4"
            noValidate
            // Sent by hand, so what was typed stays in the fields when the server gives it back.
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                const next = await createPageAction(slug, {
                  kind,
                  locale,
                  title,
                  address,
                  inMenu: inMenu && kind === 'page',
                });
                setState(next);
                if (next.status === 'done' && next.pageId !== undefined) {
                  router.push(`/studio/${slug}/setup/website/pages/${next.pageId}`);
                }
              });
            }}
          >
            <Field id="new-page-kind" label={t('site.pages.new.kind')}>
              <Select
                id="new-page-kind"
                value={kind}
                onChange={(event) => {
                  setKind(PAGE_KINDS.find((known) => known === event.target.value) ?? 'page');
                }}
                aria-describedby="new-page-kind-note"
              >
                {PAGE_KINDS.map((known) => (
                  <option key={known} value={known}>
                    {t(`site.pages.kinds.${known}`)}
                  </option>
                ))}
              </Select>
              <p id="new-page-kind-note" className="text-sm text-muted-foreground">
                {t(`site.pages.kindNotes.${kind}`)}
              </p>
            </Field>
            <Field id="new-page-title" label={t('site.pages.new.name')} error={titleError}>
              <Input
                id="new-page-title"
                value={title}
                maxLength={80}
                required
                autoComplete="off"
                onChange={(event) => {
                  setTitle(event.target.value);
                }}
                aria-invalid={titleError !== undefined}
                aria-describedby={fieldDescription('new-page-title', undefined, titleError)}
              />
            </Field>
            <Field id="new-page-locale" label={t('site.pages.language')}>
              <Select
                id="new-page-locale"
                value={locale}
                onChange={(event) => {
                  setLocale(LOCALES.find((known) => known === event.target.value) ?? home);
                }}
              >
                {LOCALES.map((known) => (
                  <option key={known} value={known}>
                    {t(`shell.languages.${known}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="new-page-address"
              label={t('site.pages.address')}
              hint={addressHint}
              error={addressError}
            >
              <Input
                id="new-page-address"
                value={address}
                required
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setTypedAddress(event.target.value);
                }}
                aria-invalid={addressError !== undefined}
                aria-describedby={fieldDescription('new-page-address', addressHint, addressError)}
              />
            </Field>
            {kind === 'page' && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={inMenu}
                  onChange={(event) => {
                    setInMenu(event.target.checked);
                  }}
                  className="size-4"
                />
                {t('site.pages.new.inMenu')}
              </label>
            )}
            {formError !== undefined && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={close}>
                {t('shell.actions.cancel')}
              </Button>
              <Button type="submit" disabled={pending}>
                {t('site.pages.new.submit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
