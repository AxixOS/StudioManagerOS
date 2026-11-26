/**
 * Writing an address, a number and a name one way, so that two spellings of
 * one person are found (ADR 0046). Kept from the old duplicate finder
 * (`TN:server/routes.ts:4301-4453`, `NA:7562a8a1`).
 */

const clean = (value: string | null | undefined): string => (value ?? '').trim();

/** Lower case, spaces made single. */
export const plainText = (value: string | null | undefined): string =>
  clean(value).toLowerCase().replace(/\s+/g, ' ');

/**
 * An address as one person has it: lower case, without a `+tag`, and for Gmail
 * without dots and with googlemail.com as gmail.com. `null` when it is not an
 * address at all.
 */
export function emailKey(email: string | null | undefined): string | null {
  const value = clean(email).toLowerCase();
  const at = value.lastIndexOf('@');
  if (at <= 0 || at === value.length - 1) return null;
  let local = value.slice(0, at);
  let domain = value.slice(at + 1);
  local = local.split('+')[0] ?? local;
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  if (local === '') return null;
  return `${local}@${domain}`;
}

/**
 * The last nine digits of a telephone number, so that +43, 0043 and a leading
 * 0 all match. `null` for fewer than seven digits: too short to be anybody's.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = clean(phone).replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.slice(-9);
}

/**
 * Short forms of first names, mapped to the full name. The old list was
 * English; the German and Austrian ones are ours, for the studios this is
 * first built for.
 */
const NICKNAMES: Record<string, string> = {
  bob: 'robert',
  rob: 'robert',
  robbie: 'robert',
  bill: 'william',
  will: 'william',
  jim: 'james',
  jimmy: 'james',
  tom: 'thomas',
  mike: 'michael',
  mick: 'michael',
  dave: 'david',
  dan: 'daniel',
  danny: 'daniel',
  chris: 'christopher',
  matt: 'matthew',
  nick: 'nicholas',
  tony: 'anthony',
  steve: 'stephen',
  joe: 'joseph',
  andy: 'andrew',
  katie: 'katherine',
  kate: 'katherine',
  kathy: 'katherine',
  liz: 'elizabeth',
  beth: 'elizabeth',
  sue: 'susan',
  peggy: 'margaret',
  maggie: 'margaret',
  sandy: 'sandra',
  hans: 'johannes',
  hannes: 'johannes',
  sepp: 'josef',
  seppi: 'josef',
  franz: 'franziskus',
  fritz: 'friedrich',
  kathi: 'katharina',
  kati: 'katharina',
  steffi: 'stefanie',
  lisi: 'elisabeth',
  sissi: 'elisabeth',
  resi: 'theresa',
  vroni: 'veronika',
  flo: 'florian',
  basti: 'sebastian',
  alex: 'alexander',
  michi: 'michael',
};

/** A first name as the duplicate finder compares it: plain, with a nickname read as the full name. */
export function firstNameKey(firstName: string | null | undefined): string {
  const plain = plainText(firstName);
  return NICKNAMES[plain] ?? plain;
}

/** How many single-letter changes turn one word into the other. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0 || b.length === 0) return Math.max(a.length, b.length);
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j] ?? 0;
      const left = row[j - 1] ?? 0;
      row[j] = Math.min(above + 1, left + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] ?? 0;
}
