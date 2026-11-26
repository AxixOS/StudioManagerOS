'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { KeyRound, MailCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { fieldText } from '@/features/shell/form-text.ts';
import { requestSignInLinkAction, type SignInState } from './actions.ts';
import { authClient } from './auth-client.ts';

const initial: SignInState = { status: 'idle' };

export function SignInForm({
  redirectTo,
  linkMinutes,
}: {
  redirectTo: string | undefined;
  linkMinutes: number;
}) {
  const t = useTranslations();
  const [state, request, pending] = useActionState(requestSignInLinkAction, initial);
  const [again, setAgain] = useState(false);
  const [passkeyFailed, setPasskeyFailed] = useState(false);

  if (state.status === 'done' && !again) {
    return (
      <div className="grid gap-3" role="status">
        <MailCheck aria-hidden className="size-8 text-success" />
        <h2 className="text-xl font-semibold">{t('auth.signIn.sent.heading')}</h2>
        <p className="text-muted-foreground">
          {t('auth.signIn.sent.body', { email: state.email ?? '', minutes: linkMinutes })}
        </p>
        <div>
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => {
              setAgain(true);
            }}
          >
            {t('auth.signIn.sent.again')}
          </Button>
        </div>
      </div>
    );
  }

  const emailError = state.status === 'error' ? fieldText(t, state.fields?.email) : undefined;

  const signInWithPasskey = async (): Promise<void> => {
    setPasskeyFailed(false);
    const result = await authClient.signIn.passkey();
    if (result.error !== null) {
      setPasskeyFailed(true);
      return;
    }
    // A full navigation, so the server sees the new session cookie.
    window.location.assign(redirectTo ?? '/start');
  };

  return (
    <div className="grid gap-5">
      <form
        action={(form) => {
          setAgain(false);
          request(form);
        }}
        className="grid gap-4"
        noValidate
      >
        <input type="hidden" name="redirectTo" value={redirectTo ?? ''} />
        <Field id="email" label={t('auth.signIn.email')} error={emailError}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email webauthn"
            required
            aria-invalid={emailError !== undefined}
            aria-describedby={fieldDescription('email', undefined, emailError)}
          />
        </Field>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('auth.signIn.submit')}
        </Button>
      </form>

      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t('auth.signIn.passkey.divider')}
        <span className="h-px flex-1 bg-border" />
      </div>

      <Button variant="outline" onClick={() => void signInWithPasskey()}>
        <KeyRound aria-hidden />
        {t('auth.signIn.passkey.button')}
      </Button>
      {passkeyFailed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('auth.signIn.passkey.failed')}
        </p>
      )}
    </div>
  );
}
