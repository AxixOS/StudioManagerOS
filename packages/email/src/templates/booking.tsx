/** @jsxRuntime automatic */
// The line above makes every tool compile this file the same way, whichever config it reads.
import { Heading, Text } from 'react-email';
import { translator, type EmailLocale } from '../translator.ts';
import { Action, Layout, styles } from './layout.tsx';

/** Which email about a booking: to the client, or the studio's own notice of a new one. */
export type BookingMail = 'confirmed' | 'reminder' | 'moved' | 'cancelled' | 'owner';

export interface BookingProps {
  mail: BookingMail;
  locale: EmailLocale;
  studioName: string;
  typeName: string;
  startsAt: Date;
  location: string | null;
  /** Who booked: named in the studio's notice. */
  clientName: string;
  /** Where the client manages the booking, or where the studio opens it. */
  url: string | null;
  /** Until when the client may still cancel or move it themselves. */
  changeableUntil: Date;
  /** When the email is written: past `changeableUntil`, it offers no change and points to the studio. */
  sentAt: Date;
  /** The studio's time zone: every time is written on its clock. */
  timeZone: string;
}

/** Each kind of email has its own words; the lines they share are in `booking`. */
const NAMESPACE = {
  confirmed: 'bookingConfirmed',
  reminder: 'bookingReminder',
  moved: 'bookingMoved',
  cancelled: 'bookingCancelled',
  owner: 'bookingOwner',
} as const;

const when = (props: BookingProps, at: Date): string =>
  new Intl.DateTimeFormat(props.locale, {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: props.timeZone,
  }).format(at);

const valuesOf = (props: BookingProps) => ({
  studio: props.studioName,
  type: props.typeName,
  when: when(props, props.startsAt),
  until: when(props, props.changeableUntil),
  where: props.location ?? '',
  hasWhere: String(props.location !== null),
  client: props.clientName,
});

export function bookingSubject(props: BookingProps): string {
  return translator(props.locale, NAMESPACE[props.mail])('subject', valuesOf(props));
}

/**
 * One email about a booking (ADR 0047). The client's say what, when and
 * where, and how to change it; the studio's notice says who booked what and
 * leads to the calendar. Every time is on the studio's clock.
 */
export function BookingEmail(props: BookingProps) {
  const t = translator(props.locale, NAMESPACE[props.mail]);
  const shared = translator(props.locale, 'booking');
  const values = valuesOf(props);
  const { mail } = props;
  const toClient = mail === 'confirmed' || mail === 'reminder' || mail === 'moved';
  // Past the type's limit the client can change nothing online: no button, and the studio to ask.
  const tooLate = toClient && props.sentAt.getTime() >= props.changeableUntil.getTime();
  return (
    <Layout locale={props.locale} preview={t('preview', values)}>
      <Heading style={styles.heading}>{t('heading', values)}</Heading>
      <Text style={styles.text}>{t('body', values)}</Text>
      {props.location !== null && mail !== 'cancelled' && (
        <Text style={styles.text}>{shared('where', values)}</Text>
      )}
      {props.url !== null && !tooLate && (
        <Action url={props.url} label={t('button')} fallback={shared('fallback')} />
      )}
      {tooLate && <Text style={styles.muted}>{shared('tooLate', values)}</Text>}
      {!tooLate && mail === 'confirmed' && (
        <Text style={styles.muted}>{shared('until', values)}</Text>
      )}
      {!tooLate && (mail === 'reminder' || mail === 'moved') && (
        <Text style={styles.muted}>{shared('change', values)}</Text>
      )}
    </Layout>
  );
}
