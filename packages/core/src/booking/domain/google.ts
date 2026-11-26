/**
 * Where a studio's Google calendar is reached (ADR 0048): Google itself where
 * the app has a client there, the stand-in the fixtures serve on this machine.
 */

export interface GoogleEndpoints {
  auth: string;
  token: string;
  freeBusy: string;
  /** The app's own client at Google; `stand-in` on this machine. */
  clientId: string;
  clientSecret: string;
}

/** Where to ask, from the environment: the stand-in on this machine, Google where a client is set. */
export function googleEndpoints(env: {
  GOOGLE_CALENDAR_URL?: string | undefined;
  GOOGLE_CLIENT_ID?: string | undefined;
  GOOGLE_CLIENT_SECRET?: string | undefined;
}): GoogleEndpoints | undefined {
  if (env.GOOGLE_CALENDAR_URL !== undefined) {
    const base = env.GOOGLE_CALENDAR_URL;
    return {
      auth: `${base}/o/oauth2/v2/auth`,
      token: `${base}/token`,
      freeBusy: `${base}/calendar/v3/freeBusy`,
      clientId: 'stand-in',
      clientSecret: 'stand-in',
    };
  }
  if (env.GOOGLE_CLIENT_ID === undefined || env.GOOGLE_CLIENT_SECRET === undefined)
    return undefined;
  return {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    freeBusy: 'https://www.googleapis.com/calendar/v3/freeBusy',
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  };
}

/**
 * What a studio is asked to allow: when it is busy, and nothing more. Writing
 * bookings into Google waits for Matt's decision (ADR 0048), and a permission
 * nothing uses is not asked for.
 */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.freebusy';
