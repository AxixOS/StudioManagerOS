/**
 * Reading a list of clients from a CSV file (ADR 0046). The browser reads the
 * file and this function reads its text, so the same rules apply wherever it
 * runs. A spreadsheet in a German-speaking country writes `;` between fields,
 * elsewhere `,`; both are found by themselves, and so is a tab.
 */

export const IMPORT_FIELDS = [
  'firstName',
  'lastName',
  'fullName',
  'email',
  'phone',
  'street',
  'postcode',
  'city',
  'country',
  'company',
  'vatId',
  'notes',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** The most rows one import takes. A larger list is split by the person. */
export const MAX_IMPORT_ROWS = 5_000;
/** The longest a value may be; anything longer is cut. */
export const MAX_VALUE = 500;

/** Headings as German and English spreadsheets write them, written plain. */
const HEADINGS: Record<ImportField, readonly string[]> = {
  firstName: ['vorname', 'first name', 'firstname', 'given name', 'first'],
  lastName: ['nachname', 'familienname', 'last name', 'lastname', 'surname', 'family name', 'last'],
  fullName: ['name', 'full name', 'kunde', 'kundin', 'client', 'customer', 'kontakt', 'contact'],
  email: ['e-mail', 'email', 'mail', 'e-mail-adresse', 'email address', 'e-mail address'],
  phone: [
    'telefon',
    'telefonnummer',
    'tel',
    'tel.',
    'handy',
    'mobil',
    'mobile',
    'phone',
    'phone number',
  ],
  street: ['straße', 'strasse', 'adresse', 'anschrift', 'street', 'address', 'address line 1'],
  postcode: ['plz', 'postleitzahl', 'postcode', 'post code', 'zip', 'zip code', 'postal code'],
  city: ['ort', 'stadt', 'wohnort', 'city', 'town'],
  country: ['land', 'country'],
  company: ['firma', 'unternehmen', 'organisation', 'company', 'organization', 'organisation name'],
  vatId: [
    'uid',
    'uid-nummer',
    'ust-id',
    'ust-idnr',
    'umsatzsteuer-id',
    'vat',
    'vat id',
    'vat number',
  ],
  notes: ['notiz', 'notizen', 'anmerkung', 'anmerkungen', 'bemerkung', 'notes', 'note', 'comments'],
};

const plain = (heading: string): string =>
  heading.trim().toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ');

/** Which field a heading names, if any. */
export function fieldOfHeading(heading: string): ImportField | undefined {
  const written = plain(heading);
  return IMPORT_FIELDS.find((field) => HEADINGS[field].includes(written));
}

/** The character between fields: the one that splits the first line most often, outside quotes. */
export function delimiterOf(text: string): ',' | ';' | '\t' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const char of firstLine) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === ',' || char === ';' || char === '\t')) counts[char] += 1;
  }
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) return ';';
  return counts['\t'] > counts[','] ? '\t' : ',';
}

/** What a spreadsheet may put before the first heading to say the file is UTF-8. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** Splits CSV text into rows of values. Quotes, doubled quotes and line breaks in quotes are kept. */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const delimiter = delimiterOf(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i] ?? '';
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"' && value.trim() === '') {
      quoted = true;
      value = '';
    } else if (char === delimiter) {
      row.push(value);
      value = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }
  if (value !== '' || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/** For each column, the field it fills, matched by its heading; `null` where none matches. */
export function guessColumns(headings: readonly string[]): (ImportField | null)[] {
  const taken = new Set<ImportField>();
  return headings.map((heading) => {
    const field = fieldOfHeading(heading);
    if (field === undefined || taken.has(field)) return null;
    taken.add(field);
    return field;
  });
}

/** One row of the file as the fields it fills. */
export type ImportRow = Partial<Record<ImportField, string>>;

/** The rows of a file under the given columns, each value trimmed and cut to length. */
export function rowsOf(
  table: readonly (readonly string[])[],
  columns: readonly (ImportField | null)[],
): ImportRow[] {
  return table.map((cells) => {
    const row: ImportRow = {};
    columns.forEach((field, index) => {
      const value = cells[index]?.trim().slice(0, MAX_VALUE) ?? '';
      if (field !== null && value !== '') row[field] = value;
    });
    return row;
  });
}

/**
 * A full name split into first and last: the last word is the surname, unless
 * the name is written "Surname, First".
 */
export function splitName(fullName: string): { firstName: string; lastName: string } {
  const name = fullName.trim().replace(/\s+/g, ' ');
  const comma = name.indexOf(',');
  if (comma > 0) {
    return { firstName: name.slice(comma + 1).trim(), lastName: name.slice(0, comma).trim() };
  }
  const space = name.lastIndexOf(' ');
  if (space < 0) return { firstName: '', lastName: name };
  return { firstName: name.slice(0, space), lastName: name.slice(space + 1) };
}
