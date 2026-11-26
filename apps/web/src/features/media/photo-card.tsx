'use client';

import type { AssetDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Badge } from '@studio/ui/card';
import { Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { describeAction, removeAction, restoreAction } from './actions.ts';
import { Thumbnail } from './thumbnail.tsx';

interface Props {
  slug: string;
  asset: AssetDto;
  mediaUrl: string;
  mayEdit: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
}

/**
 * One photograph in the library: what it looks like, what became of it, the
 * words that say what it shows, and the way out of the library and back.
 */
export function PhotoCard({ slug, asset, mediaUrl, mayEdit, selected, onSelect }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [alt, setAlt] = useState(asset.alt ?? '');
  const [problem, setProblem] = useState<string>();
  const name = asset.fileName;
  const ready = asset.status === 'ready';

  const describe = (words: string = alt): void => {
    startTransition(async () => {
      const result = await describeAction(slug, asset.id, words);
      if (result.status === 'error') {
        setProblem(fieldText(t, result.fields?.alt) ?? errorText(t, result.code));
        return;
      }
      setProblem(undefined);
      toast.done(t('media.library.saved'));
      router.refresh();
    });
  };

  const restore = (): void => {
    startTransition(async () => {
      const result = await restoreAction(slug, asset.id);
      if (result.status === 'error') toast.failed(errorText(t, result.code));
      else toast.done(t('media.library.restored', { name }));
      router.refresh();
    });
  };

  // Removing can be taken back, so it happens at once and offers an Undo (ADR 0018).
  const remove = (): void => {
    startTransition(async () => {
      const result = await removeAction(slug, asset.id);
      if (result.status === 'error') {
        const pages = (result.uses ?? []).map((use) => `${use.title} (${use.path})`).join(', ');
        toast.failed(
          result.code === 'in_use' && pages !== ''
            ? t('media.library.inUse', { name, pages })
            : errorText(t, result.code),
        );
        return;
      }
      onSelect(false);
      toast.undoable(t('media.library.removed', { name }), {
        label: t('shell.actions.undo'),
        run: restore,
      });
      router.refresh();
    });
  };

  const removeButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="justify-self-start"
      disabled={pending}
      aria-label={t('media.library.removeLabel', { name })}
      onClick={remove}
    >
      {t('media.library.remove')}
    </Button>
  );

  return (
    <li className="grid content-start gap-3 rounded-lg border bg-card p-3">
      {ready ? (
        <Thumbnail asset={asset} mediaUrl={mediaUrl} />
      ) : (
        <div className="grid aspect-[4/3] place-items-center rounded-md bg-muted p-4 text-center text-sm">
          {asset.status === 'failed' ? (
            <span className="grid gap-2">
              <Badge tone="warning" className="justify-self-center">
                {t('media.library.refused')}
              </Badge>
              <span>{t(`media.failures.${asset.failure as 'not_an_image'}`)}</span>
            </span>
          ) : (
            <span role="status">{t('media.library.processing')}</span>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm">
          <span className="block truncate font-medium" title={name}>
            {name}
          </span>
          {asset.picture !== null && (
            <span className="text-muted-foreground">
              {t('media.library.dimensions', {
                width: asset.picture.width,
                height: asset.picture.height,
              })}
            </span>
          )}
        </p>
        {mayEdit && ready && (
          <input
            type="checkbox"
            checked={selected}
            aria-label={t('media.library.select', { name })}
            className="mt-0.5 size-5 shrink-0 accent-primary"
            onChange={(event) => {
              onSelect(event.target.checked);
            }}
          />
        )}
      </div>

      {mayEdit && ready && (
        <form
          className="grid gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            describe(alt);
          }}
        >
          <Input
            value={alt}
            maxLength={200}
            aria-label={t('media.library.descriptionOf', { name })}
            aria-invalid={problem !== undefined}
            placeholder={t('media.library.placeholder')}
            onChange={(event) => {
              setAlt(event.target.value);
            }}
          />
          {asset.alt === null && asset.suggestion !== null && (
            // A model's draft (plan decision 8c). Shown as a suggestion, used only when the studio takes it.
            <div className="grid gap-1.5 rounded-md bg-muted p-2 text-sm">
              <p>
                <span className="font-medium">{t('media.library.suggested')}</span>{' '}
                {asset.suggestion}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="justify-self-start"
                disabled={pending}
                aria-label={t('media.library.useSuggestionLabel', { name })}
                onClick={() => {
                  if (asset.suggestion === null) return;
                  setAlt(asset.suggestion);
                  describe(asset.suggestion);
                }}
              >
                {t('media.library.useSuggestion')}
              </Button>
            </div>
          )}
          {problem !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {problem}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={pending || alt === (asset.alt ?? '')}
            >
              {t('media.library.save')}
            </Button>
            {removeButton}
          </div>
        </form>
      )}

      {mayEdit && !ready && asset.status !== 'processing' && removeButton}
    </li>
  );
}
