'use client';

import { Button } from '@studio/ui/button';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { createDocumentAction } from './actions.ts';

/** "New invoice", "New quote", "Invoice this booking": starts a draft and opens it. */
export function NewDocument({
  slug,
  kind,
  label,
  from,
  variant = 'default',
}: {
  slug: string;
  kind: 'invoice' | 'quote';
  label: string;
  from?: { appointmentId?: string; fromQuoteId?: string };
  variant?: 'default' | 'outline';
}) {
  const t = useTranslations();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-grid gap-1">
      <Button
        type="button"
        variant={variant}
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          startTransition(async () => {
            // It opens the new draft; it comes back only when it could not be made.
            const result = await createDocumentAction(slug, kind, from);
            setError(result.status === 'error' ? errorText(t, result.code) : undefined);
          });
        }}
      >
        <Plus aria-hidden="true" />
        {label}
      </Button>
      {error !== undefined && (
        <span role="alert" className="text-sm font-medium text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
