/**
 * The account a studio's clients pay into, printed on every invoice. An IBAN
 * carries its own check digits (ISO 13616), so a mistyped one is caught here
 * before any client pays into nowhere.
 *
 * Pure code.
 */

/** An IBAN written one way: capitals, no spaces. */
export const ibanKey = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase();

/** Whether the check digits of an IBAN add up (mod 97 = 1). */
export function ibanIsValid(iban: string): boolean {
  const key = ibanKey(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(key)) return false;
  const moved = `${key.slice(4)}${key.slice(0, 4)}`;
  let remainder = 0;
  for (const character of moved) {
    const digits = /\d/.test(character) ? character : String(character.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Four characters at a time, as people read an IBAN. */
export const ibanForPrint = (iban: string): string => ibanKey(iban).replace(/(.{4})(?=.)/g, '$1 ');

/** A BIC: eight or eleven characters. */
export const bicIsValid = (bic: string): boolean =>
  /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic.replace(/\s+/g, '').toUpperCase());
