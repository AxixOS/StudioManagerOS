'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { createGalleryAction } from './actions.ts';

/** Makes an empty gallery for one of the studio's clients, then opens it. */
export function NewGallery({
  slug,
  clients,
}: {
  slug: string;
  clients: { id: string; name: string; email: string | null }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  const titleError = fieldText(t, state.fields?.title);
  const clientError = fieldText(t, state.fields?.clientId);

  if (clients.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('galleries.new.noClients')}</p>;
  }
  return (
    <form
      className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await createGalleryAction(slug, form);
          setState(next);
          if (next.status === 'done' && next.galleryId !== undefined) {
            router.push(`/studio/${slug}/galleries/${next.galleryId}`);
          }
        });
      }}
    >
      <Field id="gallery-client" label={t('galleries.new.client')} error={clientError}>
        <Select
          id="gallery-client"
          name="clientId"
          defaultValue=""
          aria-invalid={clientError !== undefined}
          aria-describedby={fieldDescription('gallery-client', undefined, clientError)}
        >
          <option value="" disabled>
            {t('galleries.new.choose')}
          </option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.email === null ? client.name : `${client.name} (${client.email})`}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="gallery-title" label={t('galleries.new.title')} error={titleError}>
        <Input
          id="gallery-title"
          name="title"
          maxLength={120}
          autoComplete="off"
          aria-invalid={titleError !== undefined}
          aria-describedby={fieldDescription('gallery-title', undefined, titleError)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {t('galleries.new.create')}
      </Button>
      {state.status === 'error' && titleError === undefined && clientError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-3">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}
