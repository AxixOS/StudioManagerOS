'use server';

import { requestSignInLink, safePathSchema, signInRequestSchema } from '@studio/auth';
import { localeSchema } from '@studio/core/settings';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { LOCALE_COOKIE, resolveLocale } from '@/i18n/locale.ts';
import { getAuth } from '@/server/auth.ts';
import { getDatabase } from '@/server/database.ts';
import { text, type FormState } from '@/server/forms.ts';
import { getRelay } from '@/server/kernel.ts';
import { requireUser } from '@/server/session.ts';

export interface SignInState extends FormState {
  /** The address the link was asked for, echoed back so the page can say where to look. */
  email?: string;
}

/**
 * public action: anyone may ask for a sign-in link.
 *
 * It only records the request. The jobs app mints and emails the link, so
 * nothing is sent in this request (non-negotiable 4). The answer is the same
 * whether or not the address is known or over its limit.
 */
export async function requestSignInLinkAction(
  _previous: SignInState,
  form: FormData,
): Promise<SignInState> {
  const redirectTo = safePathSchema.safeParse(text(form, 'redirectTo'));
  const request = signInRequestSchema.safeParse({
    email: text(form, 'email'),
    locale: await resolveLocale(),
    ...(redirectTo.success ? { redirectTo: redirectTo.data } : {}),
  });
  if (!request.success) {
    return { status: 'error', code: 'invalid_input', fields: { email: 'invalid_format' } };
  }
  await requestSignInLink({ db: getDatabase(), relay: getRelay() }, request.data);
  return { status: 'done', email: request.data.email };
}

/** public action: choosing the interface language needs no account. */
export async function setLocaleAction(form: FormData): Promise<void> {
  const locale = localeSchema.safeParse(text(form, 'locale'));
  if (!locale.success) return;
  (await cookies()).set(LOCALE_COOKIE, locale.data, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
}

export async function signOutAction(): Promise<void> {
  await requireUser('/sign-in');
  await getAuth().api.signOut({ headers: await headers() });
  redirect('/sign-in');
}

const nameSchema = z.string().trim().min(2, 'name_too_short').max(80, 'name_too_long');

/** A person's own display name. Identity, not studio data, so it goes to the auth library. */
export async function updateNameAction(_previous: FormState, form: FormData): Promise<FormState> {
  await requireUser('/account');
  const name = nameSchema.safeParse(text(form, 'name'));
  if (!name.success) {
    return {
      status: 'error',
      code: 'invalid_input',
      fields: { name: name.error.issues[0]?.message ?? 'invalid' },
    };
  }
  await getAuth().api.updateUser({ body: { name: name.data }, headers: await headers() });
  return { status: 'done' };
}
