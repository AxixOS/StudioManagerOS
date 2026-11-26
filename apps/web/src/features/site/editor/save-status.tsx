'use client';

import { statusOf, type DraftDocument, type Editing } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useWords } from './context.tsx';

/**
 * What became of the person's typing, in a few words next to the page's name:
 * saved, on its way, or why it is not. It is read out when it changes, but
 * politely: it never interrupts what a screen reader is saying.
 */
export function SaveStatus({
  state,
  refusal,
  onRetry,
}: {
  state: Editing<DraftDocument>;
  refusal: string | undefined;
  onRetry: () => void;
}) {
  const words = useWords();
  const status = statusOf(state);
  return (
    <div className="flex items-center gap-2 text-sm">
      <p
        role="status"
        aria-live="polite"
        data-status={status}
        className="text-muted-foreground data-[status=refused]:font-medium data-[status=refused]:text-destructive data-[status=unreachable]:font-medium data-[status=unreachable]:text-destructive"
      >
        {status === 'refused'
          ? words('site.editor.status.refused', { reason: errorText(words, refusal) })
          : words(`site.editor.status.${status}`)}
      </p>
      {(status === 'refused' || status === 'unreachable') && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {words('site.editor.status.retry')}
        </Button>
      )}
    </div>
  );
}

/**
 * Somebody else saved this page while it was open here. Nothing was replaced
 * on either side; the person decides which one stays, and is told that the
 * other is given up.
 */
export function Conflict({
  open,
  onMine,
  onTheirs,
}: {
  open: boolean;
  onMine: () => Promise<void>;
  onTheirs: () => Promise<void>;
}) {
  const words = useWords();
  const [pending, setPending] = useState(false);
  const decide = (choice: () => Promise<void>): void => {
    setPending(true);
    void choice().finally(() => {
      setPending(false);
    });
  };
  return (
    <Dialog open={open}>
      <DialogContent
        // The page cannot be saved until this is decided, so it does not close by itself.
        onEscapeKeyDown={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        <DialogHeader
          title={words('site.editor.conflict.title')}
          description={words('site.editor.conflict.body')}
        />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              decide(onTheirs);
            }}
          >
            {words('site.editor.conflict.theirs')}
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              decide(onMine);
            }}
          >
            {words('site.editor.conflict.mine')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
