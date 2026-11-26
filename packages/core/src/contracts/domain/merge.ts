/**
 * A contract template's merge fields (ADR 0058), kept as the old system named them
 * (inventory §7.1) so the studio's old templates read the
 * same after the move: `[Client Name]`, `[Total Fee]`.
 *
 * A template is a list of headings and paragraphs, read from what the studio
 * typed (`readTemplate`). Fields are filled into each piece's text after it is
 * read, so a value can never make a heading or a paragraph of its own; one
 * pass, so a value that looks like a field stays as it is. A field the
 * template names that does not exist, or one with no value, is a problem that
 * stops the sending: it never goes out blank.
 *
 * Pure code.
 */

/** The fields a template may name, in the order the editor offers them. */
export const MERGE_FIELDS = [
  { token: 'Studio Name', key: 'studio-name', source: 'studio' },
  { token: 'Studio Email', key: 'studio-email', source: 'studio' },
  { token: 'Studio Phone', key: 'studio-phone', source: 'studio' },
  { token: 'Studio Address', key: 'studio-address', source: 'studio' },
  { token: 'City Name', key: 'city-name', source: 'studio' },
  { token: 'State/Country', key: 'state-country', source: 'studio' },
  { token: 'Client Name', key: 'client-name', source: 'client' },
  { token: 'Client Email', key: 'client-email', source: 'client' },
  { token: 'Client Phone', key: 'client-phone', source: 'client' },
  { token: 'Session Date', key: 'session-date', source: 'session' },
  { token: 'Session Type', key: 'session-type', source: 'session' },
  { token: 'Session Location', key: 'session-location', source: 'session' },
  { token: 'Total Fee', key: 'total-fee', source: 'money' },
  { token: 'Retainer Amount', key: 'retainer-amount', source: 'money' },
  { token: 'Balance Amount', key: 'balance-amount', source: 'money' },
  { token: 'Final Due Date', key: 'final-due-date', source: 'date' },
  { token: 'Today', key: 'today', source: 'date' },
] as const;

export type MergeField = (typeof MERGE_FIELDS)[number];
export type FieldKey = MergeField['key'];
export type FieldSource = MergeField['source'];
export const FIELD_KEYS = MERGE_FIELDS.map((field) => field.key) as [FieldKey, ...FieldKey[]];

const BY_TOKEN = new Map<string, MergeField>(MERGE_FIELDS.map((field) => [field.token, field]));

/** `[Anything in brackets]` on one line: the shape of a field. */
const TOKEN = /\[([^\][\n]{1,60})\]/g;

/** One piece of a contract: a heading, or a paragraph whose lines stay as typed. */
export type ContractBlock = { kind: 'heading' | 'paragraph'; text: string };

/** The most a template may hold: a long contract is some 40,000 characters. */
export const MAX_TEMPLATE_CHARS = 60_000;

/**
 * What the studio typed, as pieces: a blank line ends a paragraph, and a line
 * that starts with `# ` is a heading by itself.
 */
export function readTemplate(body: string): ContractBlock[] {
  const blocks: ContractBlock[] = [];
  let lines: string[] = [];
  const endParagraph = () => {
    const text = lines.join('\n').trim();
    if (text !== '') blocks.push({ kind: 'paragraph', text });
    lines = [];
  };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (line.trim() === '') {
      endParagraph();
    } else if (/^#\s+\S/.test(line)) {
      endParagraph();
      blocks.push({ kind: 'heading', text: line.replace(/^#\s+/, '').trim() });
    } else {
      lines.push(line);
    }
  }
  endParagraph();
  return blocks;
}

/** Why a contract cannot be sent as it is: a code and the field it is about. */
export type MergeProblem =
  | { code: 'unknown-field'; token: string }
  | { code: 'missing-field'; key: FieldKey }
  | { code: 'empty-template' };

export type MergeValues = Partial<Record<FieldKey, string | null>>;

/** A value as it goes into a sentence: on one line, with its spaces brought together. */
const asWritten = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim();

/** The fields a template names, each once, in the order they first stand. */
export function fieldsIn(blocks: readonly ContractBlock[]): {
  known: FieldKey[];
  unknown: string[];
} {
  const known: FieldKey[] = [];
  const unknown: string[] = [];
  for (const block of blocks) {
    for (const match of block.text.matchAll(TOKEN)) {
      const token = (match[1] ?? '').trim();
      const field = BY_TOKEN.get(token);
      if (field === undefined) {
        if (!unknown.includes(token)) unknown.push(token);
      } else if (!known.includes(field.key)) {
        known.push(field.key);
      }
    }
  }
  return { known, unknown };
}

/** Everything that keeps this template, with these values, from being sent. */
export function mergeProblems(
  blocks: readonly ContractBlock[],
  values: MergeValues,
): MergeProblem[] {
  if (blocks.length === 0) return [{ code: 'empty-template' }];
  const { known, unknown } = fieldsIn(blocks);
  return [
    ...unknown.map((token) => ({ code: 'unknown-field' as const, token })),
    ...known
      .filter((key) => asWritten(values[key]) === '')
      .map((key) => ({ code: 'missing-field' as const, key })),
  ];
}

/**
 * The pieces with every field filled in. A field with no value, or one that
 * does not exist, is left as it stands, so a preview shows what is missing;
 * `mergeProblems` is what keeps such a contract from being sent.
 */
export function mergeBlocks(
  blocks: readonly ContractBlock[],
  values: MergeValues,
): ContractBlock[] {
  return blocks.map((block) => ({
    kind: block.kind,
    text: block.text.replace(TOKEN, (whole, raw: string) => {
      const field = BY_TOKEN.get(raw.trim());
      if (field === undefined) return whole;
      const value = asWritten(values[field.key]);
      return value === '' ? whole : value;
    }),
  }));
}

/** The token a field is written with in a template, brackets and all. */
export const tokenOf = (key: FieldKey): string =>
  `[${MERGE_FIELDS.find((field) => field.key === key)?.token ?? key}]`;
