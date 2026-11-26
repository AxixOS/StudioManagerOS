/**
 * Where the owner is sent to allow the studio's calendar to be read, and where
 * Google sends them back (ADR 0048). The address back is one fixed address of
 * the app, as Google wants it registered; the signed `state` says for which
 * studio and which person, and lasts ten minutes.
 */
import { getEnv } from '@studio/config/env';
import { CALENDAR_SCOPE, googleEndpoints, signState } from '@studio/core/booking';

export const CALLBACK_PATH = '/api/google/calendar';
const STATE_MINUTES = 10;

export const callbackUrl = (): string => `${getEnv().APP_URL}${CALLBACK_PATH}`;

/** Whether this deployment can reach a Google calendar at all: Google itself, or the stand-in. */
export const calendarAvailable = (): boolean => googleEndpoints(getEnv()) !== undefined;

/** Google's page asking the owner to allow it, or `undefined` where no Google is set up. */
export function googleAuthUrl(studioId: string, userId: string, now: Date): string | undefined {
  const env = getEnv();
  const endpoints = googleEndpoints(env);
  if (endpoints === undefined) return undefined;
  const url = new URL(endpoints.auth);
  url.search = new URLSearchParams({
    client_id: endpoints.clientId,
    redirect_uri: callbackUrl(),
    response_type: 'code',
    scope: CALENDAR_SCOPE,
    // A refresh token, so the calendar can be read again without the owner.
    access_type: 'offline',
    prompt: 'consent',
    state: signState(env.AUTH_SECRET, {
      studioId,
      userId,
      until: now.getTime() + STATE_MINUTES * 60_000,
    }),
  }).toString();
  return url.toString();
}
