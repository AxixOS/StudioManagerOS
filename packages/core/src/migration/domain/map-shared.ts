/**
 * What every mapper of the old system's rows needs (ADR 0062): the shape of
 * an answer, the context a studio gives, and reading the old database's
 * values. Its rows are untrusted: every column is parsed, never cast.
 *
 * Pure code. No database, no network.
 */
import { z } from 'zod';
import { minorUnitDigits } from '../../money/domain/format.ts';

/** What the studio the rows move into says that the old rows do not. */
export interface MapContext {
  /** The studio's currency: the old system wrote none on most of its rows. */
  currency: string;
  /** The language a row is in where the old row does not say. */
  locale: 'de' | 'en';
}

/**
 * A mapped row, or why it cannot be one. `needs` names what the command must
 * supply or look up before it writes: another row's new id by its old id, a
 * hash only the command makes, the actor.
 */
export type Mapped<Value, Needs = Record<string, never>> =
  { ok: true; value: Value; needs: Needs } | { ok: false; code: string };

export const skip = (code: string): { ok: false; code: string } => ({ ok: false, code });

/** An old id: a UUID in most tables, text or a serial number in a few. */
export const oldId = z.union([z.string().min(1), z.number().int()]).transform(String);

/** Text that may be missing: an empty or blank value is none. */
export const text = z
  .string()
  .nullish()
  .transform((value) => {
    const trimmed = value?.trim() ?? '';
    return trimmed === '' ? null : trimmed;
  });

/** Text that must be there. */
export const required = z.string().trim().min(1);

/** A timestamp the old database gave as a `Date` or as text. Old timestamps carry no zone: read as UTC. */
export const instant = z.union([z.date(), z.string().min(1)]).transform((value, context) => {
  const date =
    value instanceof Date
      ? value
      : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) {
    context.addIssue({ code: 'custom', message: 'not_a_time' });
    return z.NEVER;
  }
  return date;
});

/** A day as `YYYY-MM-DD`, from a `date` column (text) or a timestamp. */
export const day = z.union([z.date(), z.string().min(1)]).transform((value, context) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    context.addIssue({ code: 'custom', message: 'not_a_day' });
    return z.NEVER;
  }
  return date.toISOString().slice(0, 10);
});

/** A `decimal` column as the old database wrote it: text such as "170.00", or a number. */
export const decimal = z.union([z.string(), z.number()]).transform(String);

/**
 * A decimal in minor units of `currency`, or `undefined` where it is no amount
 * in it: "170.00" is 17000 cents, "170.005" is refused. Never a float on the way.
 */
export function minorOf(value: string, currency: string): number | undefined {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) return undefined;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const digits = minorUnitDigits(currency);
  // Zeros past the currency's decimals are only how the column was written; anything else is refused.
  if (!/^0*$/.test(fraction.slice(digits))) return undefined;
  const minor = Number(`${whole}${fraction.slice(0, digits).padEnd(digits, '0')}`);
  if (!Number.isSafeInteger(minor)) return undefined;
  return sign === '-' ? -minor : minor;
}

/** A percentage such as "20.00" in basis points (2000), or `undefined`. */
export function basisPointsOf(value: string): number | undefined {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) return undefined;
  const [, whole = '0', fraction = ''] = match;
  if (!/^0*$/.test(fraction.slice(2))) return undefined;
  const bp = Number(`${whole}${fraction.slice(0, 2).padEnd(2, '0')}`);
  return bp <= 10_000 ? bp : undefined;
}

/** A quantity such as "1.50" in thousandths (1500), or `undefined`. */
export function milliOf(value: string): number | undefined {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) return undefined;
  const [, whole = '0', fraction = ''] = match;
  if (!/^0*$/.test(fraction.slice(3))) return undefined;
  return Number(`${whole}${fraction.slice(0, 3).padEnd(3, '0')}`);
}

/** Clips text to `max` characters, at a space where there is one near the end. */
export function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}

/** Parses an old row with `schema`, or names the first column that is wrong. */
export function parseRow<T>(
  schema: z.ZodType<T>,
  row: Record<string, unknown>,
): { ok: true; row: T } | { ok: false; code: string } {
  const parsed = schema.safeParse(row);
  if (parsed.success) return { ok: true, row: parsed.data };
  const column = parsed.error.issues[0]?.path.join('.') ?? 'row';
  return { ok: false, code: `column_invalid:${column}` };
}
