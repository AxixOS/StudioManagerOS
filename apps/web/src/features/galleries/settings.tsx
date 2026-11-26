'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { updateGalleryAction } from './actions.ts';

export interface GallerySettingsValues {
  title: string;
  watermark: boolean;
  downloads: 'original' | 'web' | 'none';
  selecting: boolean;
  selectionMax: number | null;
  lastDay: string | null;
}

/**
 * A gallery's title and settings (ADR 0054). A watermarked gallery has no
 * downloads, so choosing the watermark takes the download choice away.
 */
export function GallerySettings({
  slug,
  galleryId,
  values,
  sent,
}: {
  slug: string;
  galleryId: string;
  values: GallerySettingsValues;
  /** Whether it was sent: until then its last day follows from the send. */
  sent: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [watermark, setWatermark] = useState(values.watermark);
  const [pending, startTransition] = useTransition();
  const titleError = fieldText(t, state.fields?.title);
  const maxError = fieldText(t, state.fields?.selectionMax);

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const next = await updateGalleryAction(slug, galleryId, form);
          setState(next);
          if (next.status !== 'done') return;
          toast.done(t('galleries.settings.saved'));
          router.refresh();
        });
      }}
    >
      <Field id="gallery-settings-title" label={t('galleries.settings.title')} error={titleError}>
        <Input
          id="gallery-settings-title"
          name="title"
          defaultValue={values.title}
          maxLength={120}
          aria-invalid={titleError !== undefined}
          aria-describedby={fieldDescription('gallery-settings-title', undefined, titleError)}
        />
      </Field>
      <Field
        id="gallery-settings-day"
        label={t('galleries.settings.lastDay')}
        hint={sent ? undefined : t('galleries.settings.lastDayHint')}
      >
        <Input
          id="gallery-settings-day"
          name="openUntil"
          type="date"
          defaultValue={values.lastDay ?? ''}
          aria-describedby={fieldDescription(
            'gallery-settings-day',
            sent ? undefined : t('galleries.settings.lastDayHint'),
            undefined,
          )}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="watermark"
          checked={watermark}
          onChange={(event) => {
            setWatermark(event.target.checked);
          }}
        />
        {t('galleries.settings.watermark')}
      </label>
      <Field
        id="gallery-settings-downloads"
        label={t('galleries.settings.downloads')}
        hint={watermark ? t('galleries.settings.noDownloads') : undefined}
      >
        <Select
          id="gallery-settings-downloads"
          name="downloads"
          defaultValue={
            values.downloads === 'none' && !values.watermark ? 'none' : values.downloads
          }
          disabled={watermark}
          aria-describedby={fieldDescription(
            'gallery-settings-downloads',
            watermark ? t('galleries.settings.noDownloads') : undefined,
            undefined,
          )}
        >
          <option value="original">{t('galleries.settings.original')}</option>
          <option value="web">{t('galleries.settings.web')}</option>
          <option value="none">{t('galleries.settings.none')}</option>
        </Select>
      </Field>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="selecting" defaultChecked={values.selecting} />
        {t('galleries.settings.selecting')}
      </label>
      <Field id="gallery-settings-max" label={t('galleries.settings.max')} error={maxError}>
        <Input
          id="gallery-settings-max"
          name="selectionMax"
          inputMode="numeric"
          defaultValue={values.selectionMax === null ? '' : String(values.selectionMax)}
          aria-invalid={maxError !== undefined}
          aria-describedby={fieldDescription('gallery-settings-max', undefined, maxError)}
        />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {t('galleries.settings.save')}
        </Button>
      </div>
      {state.status === 'error' && titleError === undefined && maxError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
          {errorText(t, state.code)}
        </p>
      )}
    </form>
  );
}
