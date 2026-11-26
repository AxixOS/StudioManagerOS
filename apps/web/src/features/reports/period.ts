/**
 * The period a report or an export covers (ADR 0060): whole days on the
 * studio's clock, read from the address (`?from=…&to=…`), this month when the
 * address names none or names one that cannot be read. The command checks it
 * again; this only picks what the page shows first.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface Period {
  from: string;
  to: string;
}

/** Today on the studio's clock, as `YYYY-MM-DD`. */
export const todayOn = (timeZone: string, now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);

const lastDayOf = (year: number, month: number): string =>
  new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

/** The month, the month before and the year that hold today, for the quick choices. */
export function presets(
  today: string,
): { key: 'thisMonth' | 'lastMonth' | 'thisYear'; period: Period }[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const before = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    {
      key: 'thisMonth',
      period: { from: `${String(year)}-${pad(month)}-01`, to: lastDayOf(year, month) },
    },
    {
      key: 'lastMonth',
      period: {
        from: `${String(before.year)}-${pad(before.month)}-01`,
        to: lastDayOf(before.year, before.month),
      },
    },
    { key: 'thisYear', period: { from: `${String(year)}-01-01`, to: `${String(year)}-12-31` } },
  ];
}

/** The period the address asks for, or this month. */
export function periodFrom(
  search: Record<string, string | string[] | undefined>,
  today: string,
): Period {
  const from = search.from;
  const to = search.to;
  if (
    typeof from === 'string' &&
    typeof to === 'string' &&
    DAY.test(from) &&
    DAY.test(to) &&
    from <= to
  ) {
    return { from, to };
  }
  const [thisMonth] = presets(today);
  return thisMonth?.period ?? { from: today, to: today };
}
