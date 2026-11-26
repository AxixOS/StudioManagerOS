'use client';

import type { GalleryDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from '@studio/ui/dialog';
import { Field, Select } from '@studio/ui/form';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { addToGalleryAction } from './actions.ts';

interface Props {
  slug: string;
  galleries: readonly GalleryDto[];
  assetIds: readonly string[];
  /** False while a selected photograph has no description yet. */
  ready: boolean;
  onAdded: (added: { count: number; page: string; inEditor: boolean }) => void;
}

const keyOf = (gallery: GalleryDto): string => `${gallery.pageId}:${gallery.blockId}`;

/**
 * Puts the selected photographs into a gallery on a page. They go into a new
 * draft of that page: the public sees nothing until the draft is published,
 * which is its own approved step on the Website screen.
 */
export function AddToGallery({ slug, galleries, assetIds, ready, onAdded }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();

  const key = chosen ?? (galleries[0] === undefined ? '' : keyOf(galleries[0]));
  const gallery = galleries.find((candidate) => keyOf(candidate) === key);

  const add = (): void => {
    if (gallery === undefined) return;
    startTransition(async () => {
      const result = await addToGalleryAction(
        slug,
        { pageId: gallery.pageId, blockId: gallery.blockId, baseVersion: gallery.version },
        [...assetIds],
      );
      if (result.status === 'error') {
        setProblem(errorText(t, result.code));
        return;
      }
      setProblem(undefined);
      setOpen(false);
      onAdded({
        count: result.added ?? 0,
        page: gallery.title,
        inEditor: result.inEditor ?? false,
      });
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setProblem(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={assetIds.length === 0 || !ready}>{t('media.add.open')}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader title={t('media.add.heading')} description={t('media.add.intro')} />
        {galleries.length === 0 ? (
          <p className="text-sm">{t('media.add.none')}</p>
        ) : (
          <Field id={fieldId} label={t('media.add.choose')} error={problem}>
            <Select
              id={fieldId}
              value={key}
              aria-invalid={problem !== undefined}
              aria-describedby={problem === undefined ? undefined : `${fieldId}-error`}
              onChange={(event) => {
                setChosen(event.target.value);
              }}
            >
              {galleries.map((candidate) => (
                <option key={keyOf(candidate)} value={keyOf(candidate)}>
                  {t('media.add.gallery', {
                    page: candidate.heading ?? candidate.title,
                    path: candidate.path,
                    pictures: candidate.pictures,
                  })}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('shell.actions.cancel')}</Button>
          </DialogClose>
          <Button disabled={pending || gallery === undefined} onClick={add}>
            {t('media.add.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
