/**
 * How long a contract waits for its signature, the words of the consent each
 * signer gives, and where each field's value comes from (ADR 0058).
 *
 * A field is filled from what the app knows (the legal profile, the client,
 * the appointment), and what the studio typed on the draft wins over it. A
 * field nobody filled stays empty, and `mergeProblems` keeps the contract
 * from being sent.
 *
 * Pure code.
 */
import type { FieldKey, MergeValues } from './merge.ts';

const DAY = 86_400_000;

/** A sent contract waits this long for the client's signature, then closes. */
export const SIGN_DAYS = 30;
export const signUntil = (sentAt: Date): Date => new Date(sentAt.getTime() + SIGN_DAYS * DAY);

/**
 * The box each signer ticks, in the contract's language. Its words are kept
 * with the signature exactly as the page showed them.
 */
export const CONSENT = {
  de: 'Ich habe diesen Vertrag gelesen und unterschreibe ihn elektronisch.',
  en: 'I have read this contract and sign it electronically.',
} as const satisfies Record<'de' | 'en', string>;

/** The most a client may write when declining. */
export const MAX_DECLINE_REASON = 1000;

/** What the app knows that a contract may name. Every part may be missing. */
export type FieldSources = {
  locale: 'de' | 'en';
  timeZone: string;
  /** The day the contract is sent, or today for a preview. */
  today: Date;
  studio: {
    name: string;
    email: string | null;
    phone: string | null;
    street: string | null;
    postcode: string | null;
    city: string | null;
    country: string | null;
  };
  client: { name: string; email: string | null; phone: string | null };
  session: { startsAt: Date; type: string | null; location: string | null } | null;
};

/** A day as a contract writes it: "20 February 2027", "20. Februar 2027". */
export const writtenDay = (day: Date, locale: 'de' | 'en', timeZone: string): string =>
  new Intl.DateTimeFormat(locale === 'de' ? 'de-AT' : 'en-GB', {
    dateStyle: 'long',
    timeZone,
  }).format(day);

const present = (value: string | null | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
};

/** Every field's value as the app knows it, before what the studio typed. */
export function knownValues(sources: FieldSources): MergeValues {
  const { studio, client, session } = sources;
  const day = (moment: Date) => writtenDay(moment, sources.locale, sources.timeZone);
  const postcodeCity = [present(studio.postcode), present(studio.city)].filter(Boolean).join(' ');
  return {
    'studio-name': present(studio.name),
    'studio-email': present(studio.email),
    'studio-phone': present(studio.phone),
    // The street, then the postcode with the city: the templates write them one after the other.
    'studio-address': present(studio.street),
    'city-name': present(postcodeCity),
    'state-country': present(studio.country),
    'client-name': present(client.name),
    'client-email': present(client.email),
    'client-phone': present(client.phone),
    'session-date': session === null ? null : day(session.startsAt),
    'session-type': present(session?.type),
    'session-location': present(session?.location),
    today: day(sources.today),
  };
}

/** The values a contract is filled with: what the studio typed, where it typed something, else what the app knows. */
export function contractValues(
  sources: FieldSources,
  typed: Partial<Record<FieldKey, string>>,
): MergeValues {
  const known = knownValues(sources);
  const values: MergeValues = { ...known };
  for (const [key, value] of Object.entries(typed) as [FieldKey, string][]) {
    // The day it is signed on is the day it is sent: nobody types it.
    if (key === 'today') continue;
    const written = present(value);
    if (written !== null) values[key] = written;
  }
  return values;
}
