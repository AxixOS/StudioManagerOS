/**
 * A calendar day in a page's language: "17. November 2026". `day` is a day
 * already (`2026-11-17`), worked out in the studio's time zone, so no time zone
 * can move it here.
 */
export function formatDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}
