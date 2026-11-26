'use client';

import { toast as show, Toaster as Sonner } from 'sonner';

/** Mount once, in the root layout. Toasts are announced to screen readers. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast: 'rounded-lg border bg-card text-card-foreground shadow-lg',
          actionButton: 'rounded-md bg-primary px-3 text-primary-foreground',
        },
      }}
    />
  );
}

/** How long an Undo stays on screen (ADR 0018: about ten seconds). */
export const UNDO_MILLISECONDS = 10_000;

export const toast = {
  done(message: string): void {
    show.success(message);
  },
  failed(message: string): void {
    show.error(message);
  },
  /**
   * For a change that can be taken back: says what happened and offers Undo.
   * Deleting with an Undo is the default; a confirmation dialog is for what cannot be undone.
   */
  undoable(message: string, undo: { label: string; run: () => void }): void {
    show(message, {
      duration: UNDO_MILLISECONDS,
      action: { label: undo.label, onClick: undo.run },
    });
  },
};
