/**
 * The settings every studio must choose for itself. There are no defaults on
 * purpose: the old system shipped one studio's language, time zone and currency
 * to every other studio (docs/brief.md, fragility 14).
 */
import { z } from 'zod';

/** Languages the interface exists in (ADR 0014). */
export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const localeSchema = z.enum(LOCALES);

const timeZones = new Set(Intl.supportedValuesOf('timeZone'));
const currencies = new Set(Intl.supportedValuesOf('currency'));

/** An IANA time zone this runtime knows, e.g. `Europe/Vienna`. */
export const timeZoneSchema = z
  .string()
  .refine((zone) => zone === 'UTC' || timeZones.has(zone), 'time_zone_unknown');

/** An ISO 4217 code this runtime knows, e.g. `EUR`. */
export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((code) => currencies.has(code), 'currency_unknown');

export const studioNameSchema = z.string().trim().min(2, 'name_too_short').max(80, 'name_too_long');

export const studioProfileSchema = z.strictObject({
  name: studioNameSchema,
  defaultLocale: localeSchema,
  timeZone: timeZoneSchema,
  currency: currencySchema,
});

export type StudioProfile = z.infer<typeof studioProfileSchema>;

export const listTimeZones = (): string[] => ['UTC', ...timeZones].sort();
export const listCurrencies = (): string[] => [...currencies].sort();
