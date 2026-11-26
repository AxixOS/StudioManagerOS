'use client';

import type { VersionLineDto } from '@studio/core';
import type { PageDocument } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Badge } from '@studio/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { toast } from '@studio/ui/toaster';
import { History as HistoryIcon } from 'lucide-react';
import { useFormatter } from 'next-intl';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { versionAction, versionsAction } from './actions.ts';
import { useWords } from './context.tsx';

/**
 * The versions of a page: what was kept or published, newest first. Putting one
 * back brings its content into the editor as a change like any other. Nothing
 * is published by it, and the versions themselves never change.
 */
export function History({
  slug,
  pageId,
  onRestore,
}: {
  slug: string;
  pageId: string;
  onRestore: (document: PageDocument, version: number) => void;
}) {
  const words = useWords();
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<VersionLineDto[]>();
  const [pending, setPending] = useState(false);

  const show = (): void => {
    setOpen(true);
    setVersions(undefined);
    void versionsAction(slug, pageId).then((answer) => {
      if (answer.versions === undefined) toast.failed(errorText(words, answer.code));
      setVersions(answer.versions ?? []);
    });
  };

  const restore = (version: number): void => {
    setPending(true);
    void versionAction(slug, pageId, version)
      .then((answer) => {
        if (answer.document === undefined) {
          toast.failed(errorText(words, answer.code));
          return;
        }
        onRestore(answer.document, version);
        setOpen(false);
      })
      .finally(() => {
        setPending(false);
      });
  };

  return (
    <>
      <Button type="button" variant="outline" onClick={show}>
        <HistoryIcon aria-hidden />
        {words('site.editor.history.button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <DialogHeader
            title={words('site.editor.history.title')}
            description={words('site.editor.history.description')}
          />
          {versions === undefined ? (
            <p className="text-sm text-muted-foreground">{words('site.editor.history.loading')}</p>
          ) : (
            <ol className="grid gap-2">
              {versions.map((line) => (
                <li
                  key={line.version}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div className="grid gap-0.5">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {words('site.editor.history.version', { version: line.version })}
                      {line.live && <Badge tone="success">{words('site.pages.live')}</Badge>}
                    </p>
                    <p className="text-muted-foreground">
                      {words('site.editor.history.line', {
                        title: line.title,
                        when: format.dateTime(new Date(line.createdAt), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }),
                        by: words(`site.editor.by.${line.by}`),
                      })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    aria-label={words('site.editor.history.restoreLabel', {
                      version: line.version,
                    })}
                    onClick={() => {
                      restore(line.version);
                    }}
                  >
                    {words('site.editor.history.restore')}
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOpen(false);
              }}
            >
              {words('site.editor.history.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
