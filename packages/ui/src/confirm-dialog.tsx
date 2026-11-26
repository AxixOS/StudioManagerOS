'use client';

import { AlertDialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { overlayClass, panelClass } from './dialog.tsx';

export interface ConfirmDialogProps {
  open: boolean;
  /** Says exactly what will happen, as a question: "Send this invitation?" */
  title: string;
  description?: ReactNode;
  /** The facts of the action: who receives it, how much, what is deleted. */
  facts?: readonly { label: string; value: string }[];
  /** Names the action, never just "OK": "Approve & send". */
  confirmLabel: string;
  cancelLabel: string;
  /** For an action that cannot be undone. */
  tone?: 'default' | 'destructive';
  /** True while the action runs. Both buttons wait. */
  pending?: boolean;
  /** Shown when the action failed, so the person can read why and try again. */
  error?: string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The one in-app confirmation (ADR 0018, non-negotiable 12). It replaces
 * `window.confirm`, which a browser can suppress. For a command that needs
 * approval it shows the proposal's preview: what a person confirms here is
 * exactly what was stored (ADR 0020).
 *
 * It is an alert dialog: focus stays inside, Escape cancels, and nothing behind
 * it can be clicked.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  facts = [],
  confirmLabel,
  cancelLabel,
  tone = 'default',
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onCancel();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlayClass} />
        <AlertDialog.Content className={panelClass}>
          <div className="grid gap-1.5">
            <AlertDialog.Title className="text-lg font-semibold">{title}</AlertDialog.Title>
            {description !== undefined && (
              <AlertDialog.Description className="text-sm text-muted-foreground">
                {description}
              </AlertDialog.Description>
            )}
          </div>

          {facts.length > 0 && (
            <dl className="grid gap-0 rounded-md border bg-muted/50 text-sm">
              {facts.map((fact) => (
                <div
                  key={fact.label}
                  className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b px-3 py-2 last:border-b-0"
                >
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="font-medium break-all">{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {error !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" disabled={pending}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            <Button
              variant={tone === 'destructive' ? 'destructive' : 'default'}
              disabled={pending}
              aria-busy={pending}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
