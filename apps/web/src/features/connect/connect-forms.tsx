'use client';

import { Button } from '@studio/ui/button';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { chooseStudioAction, consentAction } from './actions.ts';

/** The signed query of the authorization, exactly as the page's address carries it: the signature covers it. */
const signedQuery = (): string => window.location.search.replace(/^\?/, '');

/** One button per studio the person works for: the MCP client acts in the one they press (ADR 0057). */
export function StudioPicker({ studios }: { studios: { id: string; name: string }[] }) {
  const t = useTranslations();
  const [errorCode, setErrorCode] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid gap-3">
      <ul className="grid gap-2">
        {studios.map((studio) => (
          <li key={studio.id}>
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  const answer = await chooseStudioAction(studio.id, signedQuery());
                  setErrorCode(answer.code);
                });
              }}
            >
              {studio.name}
            </Button>
          </li>
        ))}
      </ul>
      {errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, errorCode)}
        </p>
      )}
    </div>
  );
}

/** Let the client in, or not. Either answer goes back to the client. */
export function ConsentButtons() {
  const t = useTranslations();
  const [errorCode, setErrorCode] = useState<string>();
  const [pending, startTransition] = useTransition();
  const answer = (accept: boolean) => {
    startTransition(async () => {
      const result = await consentAction(accept, signedQuery());
      setErrorCode(result.code);
    });
  };
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            answer(true);
          }}
        >
          {t('connect.consent.allow')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            answer(false);
          }}
        >
          {t('connect.consent.deny')}
        </Button>
      </div>
      {errorCode !== undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, errorCode)}
        </p>
      )}
    </div>
  );
}
