/**
 * What only exists so that this machine can stand in for the outside world:
 * Google Places, Google's calendar, Stripe, WHCC, and the invented websites the
 * reader may fetch. Each is allowed in development and test only, and only on
 * this machine. Stripe's stand-in is also never handed a real key, and WHCC's
 * live host is for production alone.
 */
import { localDev } from './local-dev.ts';

/** `*.localhost` is this machine by definition (RFC 6761), like `localhost` itself. */
export function isOnThisMachine(address: string): boolean {
  const { hostname } = new URL(address);
  return ['127.0.0.1', 'localhost', '[::1]'].includes(hostname) || hostname.endsWith('.localhost');
}

interface StandIns {
  APP_ENV: string;
  PLACES_URL?: string | undefined;
  GOOGLE_CALENDAR_URL?: string | undefined;
  STRIPE_API_URL?: string | undefined;
  STRIPE_SECRET_KEY?: string | undefined;
  STRIPE_WEBHOOK_SECRET?: string | undefined;
  WHCC_API_URL?: string | undefined;
  RESEND_API_URL?: string | undefined;
  OUTBOUND_LOCAL_HOSTS: readonly string[];
}

export function standInProblems(env: StandIns): string[] {
  const problems: string[] = [];
  const localOnly = env.APP_ENV === 'development' || env.APP_ENV === 'test';
  const onlyHere = (name: string, of: string, address: string | undefined): void => {
    if (address !== undefined && !(localOnly && isOnThisMachine(address))) {
      problems.push(
        `${name} is a local stand-in for ${of}: only in development and test, and only on this machine`,
      );
    }
  };
  onlyHere('PLACES_URL', 'Google', env.PLACES_URL);
  onlyHere('GOOGLE_CALENDAR_URL', 'Google', env.GOOGLE_CALENDAR_URL);
  onlyHere('STRIPE_API_URL', 'Stripe', env.STRIPE_API_URL);
  // Resend's stand-in (ADR 0059) lives on this machine; the suite never reaches Resend itself.
  if (env.RESEND_API_URL !== undefined && isOnThisMachine(env.RESEND_API_URL)) {
    onlyHere('RESEND_API_URL', 'Resend', env.RESEND_API_URL);
  }
  if (
    env.APP_ENV === 'test' &&
    env.RESEND_API_URL !== undefined &&
    !isOnThisMachine(env.RESEND_API_URL)
  ) {
    problems.push('RESEND_API_URL must name the stand-in in test: the suite never reaches Resend');
  }

  // The stand-in is handed the fixed local values only, so a real key never travels to it.
  if (env.STRIPE_API_URL !== undefined) {
    if (
      env.STRIPE_SECRET_KEY !== undefined &&
      env.STRIPE_SECRET_KEY !== localDev.stripe.secretKey
    ) {
      problems.push(
        'STRIPE_SECRET_KEY must be the local value while STRIPE_API_URL names the stand-in',
      );
    }
    if (
      env.STRIPE_WEBHOOK_SECRET !== undefined &&
      env.STRIPE_WEBHOOK_SECRET !== localDev.stripe.webhookSecret
    ) {
      problems.push(
        'STRIPE_WEBHOOK_SECRET must be the local value while STRIPE_API_URL names the stand-in',
      );
    }
  }
  // The suite never reaches Stripe, not even its test mode: it pays the stand-in.
  if (
    env.APP_ENV === 'test' &&
    env.STRIPE_SECRET_KEY !== undefined &&
    env.STRIPE_API_URL === undefined
  ) {
    problems.push('STRIPE_API_URL must name the stand-in in test: the suite never reaches Stripe');
  }

  // The print lab (ADR 0055): its live host places real, billed orders, so only production
  // may name it; the suite never reaches WHCC at all, not even its stage host.
  if (env.WHCC_API_URL !== undefined) {
    const { hostname } = new URL(env.WHCC_API_URL);
    if (isOnThisMachine(env.WHCC_API_URL)) {
      onlyHere('WHCC_API_URL', 'WHCC', env.WHCC_API_URL);
    } else if (hostname === 'apis.whcc.com' && env.APP_ENV !== 'production') {
      problems.push('WHCC_API_URL names the live lab: only production may place real orders');
    } else if (env.APP_ENV === 'test') {
      problems.push('WHCC_API_URL must name the stand-in in test: the suite never reaches WHCC');
    }
  }

  if (env.OUTBOUND_LOCAL_HOSTS.length > 0 && !localOnly) {
    problems.push(
      'OUTBOUND_LOCAL_HOSTS must not be set outside development and test: the website reader reaches public addresses only',
    );
  }
  for (const entry of env.OUTBOUND_LOCAL_HOSTS) {
    if (!/^(127\.0\.0\.1|([a-z0-9-]+\.)?localhost):\d{2,5}$/.test(entry)) {
      problems.push(
        `OUTBOUND_LOCAL_HOSTS: "${entry}" is not an address on this machine with a port`,
      );
    }
  }
  return problems;
}
