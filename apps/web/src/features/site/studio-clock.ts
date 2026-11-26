/**
 * A moment on the studio's clock, in the reader's language:
 * "Fri, 20 Nov 2026, 09:00". Plain code, for the server's screens and the
 * browser's alike.
 */
export function onStudioClock(at: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(at));
}
