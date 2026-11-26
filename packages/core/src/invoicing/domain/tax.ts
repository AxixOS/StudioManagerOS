/**
 * The VAT rates a studio may put on a line, by the country it is taxed in, and
 * what a VAT id says about its country (ADR 0050). Rates are basis points:
 * 2000 is 20 %. ⚖ The rates are the ones in force; a change of law is a
 * change here.
 *
 * Pure code.
 */

/** The countries a studio can be taxed in, with their rates, the standard one first. */
export const TAX_RATES = {
  AT: [2000, 1300, 1000, 0],
  DE: [1900, 700, 0],
  GB: [2000, 500, 0],
} as const satisfies Record<string, readonly number[]>;

export type TaxCountry = keyof typeof TAX_RATES;
export const TAX_COUNTRIES = Object.keys(TAX_RATES) as TaxCountry[];

export const ratesFor = (country: TaxCountry): readonly number[] => TAX_RATES[country];
export const standardRate = (country: TaxCountry): number => TAX_RATES[country][0];

/** The member states of the EU, by the prefix their VAT ids carry (Greece's is EL). */
const EU_PREFIXES = new Set(
  'AT BE BG CY CZ DE DK EE EL ES FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '),
);

/** A VAT id written one way: capitals, no spaces or dots. */
export const vatIdKey = (vatId: string): string => vatId.replace(/[\s.-]/g, '').toUpperCase();

/** The EU country a VAT id belongs to, or `undefined` when it is none. */
export function euCountryOf(vatId: string): string | undefined {
  const key = vatIdKey(vatId);
  const prefix = key.slice(0, 2);
  return EU_PREFIXES.has(prefix) && /^[A-Z]{2}[A-Z0-9]{2,12}$/.test(key) ? prefix : undefined;
}

/**
 * Whether a client's VAT id allows reverse charge for a studio taxed in
 * `country`: a business in another EU member state. Whether the id is valid
 * is VIES's to say; this is only the shape.
 */
export function reverseChargePossible(country: TaxCountry, clientVatId: string | null): boolean {
  if (clientVatId === null) return false;
  const client = euCountryOf(clientVatId);
  const own = country === 'AT' || country === 'DE' ? country : undefined;
  return client !== undefined && own !== undefined && client !== own;
}
