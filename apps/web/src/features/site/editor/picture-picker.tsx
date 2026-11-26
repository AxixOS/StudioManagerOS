'use client';

import type { AssetDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Thumbnail } from '@/features/media/thumbnail.tsx';
import { useSurroundings, useWords } from './context.tsx';

/**
 * Choosing from the library. Only photographs that are ready and described are
 * offered: a picture on a page always says in words what it shows, so one
 * without words cannot be chosen here. It gets them in the library first.
 */
export function PicturePicker({
  open,
  many,
  taken,
  room = 1,
  onClose,
  onChosen,
}: {
  open: boolean;
  /** Whether several can be chosen at once, as for a gallery. */
  many: boolean;
  /** The photographs the gallery shows already: they are not offered again. */
  taken: readonly string[];
  /** How many more the gallery can hold. */
  room?: number;
  onClose: () => void;
  onChosen: (assets: AssetDto[]) => void;
}) {
  const words = useWords();
  const { slug, pictures, mediaUrl, refreshPictures } = useSurroundings();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const offered = [...pictures.values()].filter((asset) => !taken.includes(asset.ref));

  const close = (): void => {
    setChosen([]);
    onClose();
  };
  const confirm = (refs: readonly string[]): void => {
    onChosen(offered.filter((asset) => refs.includes(asset.ref)));
    close();
  };
  const toggle = (ref: string): void => {
    if (!many) {
      confirm([ref]);
      return;
    }
    setChosen((current) => {
      if (current.includes(ref)) return current.filter((other) => other !== ref);
      return current.length >= room ? current : [...current, ref];
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-4rem)] max-w-3xl overflow-y-auto">
        <DialogHeader
          title={words('site.editor.picker.title')}
          description={words('site.editor.picker.description')}
        />
        {offered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{words('site.editor.picker.empty')}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {offered.map((asset) => {
              const on = chosen.includes(asset.ref);
              return (
                <li key={asset.ref}>
                  <button
                    type="button"
                    aria-pressed={many ? on : undefined}
                    onClick={() => {
                      toggle(asset.ref);
                    }}
                    className="relative grid w-full gap-1.5 rounded-md border p-2 text-left text-sm hover:bg-accent aria-pressed:border-foreground aria-pressed:bg-accent"
                  >
                    <Thumbnail asset={asset} mediaUrl={mediaUrl} />
                    <span className="line-clamp-2">{asset.alt}</span>
                    {on && (
                      <Check
                        aria-hidden
                        className="absolute top-3 right-3 size-5 rounded-full bg-foreground p-0.5 text-background"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter className="sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" size="sm" asChild>
              <Link href={`/studio/${slug}/setup/website/photographs`} target="_blank">
                {words('site.editor.picker.library')}
              </Link>
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={refreshPictures}>
              {words('site.editor.picker.refresh')}
            </Button>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={close}>
              {words('shell.actions.cancel')}
            </Button>
            {many && (
              <Button
                type="button"
                disabled={chosen.length === 0}
                onClick={() => {
                  confirm(chosen);
                }}
              >
                {words('site.editor.picker.add', { count: chosen.length })}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
