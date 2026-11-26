/**
 * What an editor asks for in each kind of block: one list of fields per block
 * type, in the order a person fills them in.
 *
 * This is the fourth place a block type lives in, after its schema, its sample
 * and its renderer. TypeScript refuses to compile until a new block type has
 * its fields here, and a test holds every list against the block's schema: a
 * field the schema has and this list forgot would be content nobody can type.
 *
 * Pure data. The screen decides what a "line" or a "picture" looks like.
 */
import { FORM_ASKS, MAX_GALLERY_PICTURES, POST_LIST_SIZES, type BlockType } from './blocks.ts';

interface Named {
  /** The key the value is stored under in its record. */
  key: string;
  /** The name its label is filed under, where the key alone would be ambiguous. */
  label?: string;
}

export type FieldSpec =
  /** One line of text. */
  | (Named & { kind: 'line'; optional?: true })
  /** A few lines of plain text. */
  | (Named & { kind: 'lines'; optional?: true })
  /** Paragraphs and lists with bold, italic and links; `headings` adds headings. */
  | (Named & { kind: 'formatted'; headings?: true })
  | (Named & { kind: 'picture'; optional?: true })
  /** Pictures in an order: a gallery. */
  | (Named & { kind: 'pictures'; max: number })
  /** Where a button or a row leads. */
  | (Named & { kind: 'link'; optional?: true })
  /** One of a few values. `numeric`: the value is stored as a number. */
  | (Named & { kind: 'choice'; options: readonly string[]; optional?: true; numeric?: true })
  /** A calendar day, or none. */
  | (Named & { kind: 'day' })
  | (Named & { kind: 'price' })
  /** Fields that are stored together, like a button's label and its link. */
  | (Named & { kind: 'group'; fields: readonly FieldSpec[]; optional?: true })
  /** Rows a person adds, orders and removes. `named`: the field a row is called by. */
  | (Named & { kind: 'rows'; fields: readonly FieldSpec[]; max: number; named: string });

const button = [
  { kind: 'line', key: 'label' },
  { kind: 'link', key: 'href' },
] as const satisfies readonly FieldSpec[];

export const BLOCK_FIELDS = {
  hero: [
    { kind: 'line', key: 'eyebrow', optional: true },
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'text', optional: true },
    { kind: 'picture', key: 'image', optional: true },
    { kind: 'rows', key: 'actions', fields: button, max: 2, named: 'label' },
  ],
  'rich-text': [{ kind: 'formatted', key: 'body', headings: true }],
  'image-text': [
    { kind: 'line', key: 'heading' },
    { kind: 'formatted', key: 'body' },
    { kind: 'picture', key: 'image' },
    { kind: 'choice', key: 'imageSide', options: ['start', 'end'] },
    { kind: 'group', key: 'action', fields: button, optional: true },
  ],
  services: [
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'intro', optional: true },
    {
      kind: 'rows',
      key: 'items',
      label: 'services',
      max: 12,
      named: 'title',
      fields: [
        { kind: 'line', key: 'title', label: 'serviceTitle' },
        { kind: 'lines', key: 'text', optional: true },
        { kind: 'picture', key: 'image', optional: true },
        { kind: 'link', key: 'href', optional: true },
      ],
    },
  ],
  'price-list': [
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'intro', optional: true },
    {
      kind: 'rows',
      key: 'groups',
      max: 10,
      named: 'title',
      fields: [
        { kind: 'line', key: 'title', label: 'groupTitle', optional: true },
        {
          kind: 'rows',
          key: 'items',
          label: 'prices',
          max: 30,
          named: 'name',
          fields: [
            { kind: 'line', key: 'name' },
            { kind: 'lines', key: 'description', optional: true },
            { kind: 'price', key: 'pricing' },
          ],
        },
      ],
    },
    { kind: 'lines', key: 'note', optional: true },
  ],
  portfolio: [
    { kind: 'line', key: 'heading', optional: true },
    { kind: 'lines', key: 'intro', optional: true },
    { kind: 'pictures', key: 'images', max: MAX_GALLERY_PICTURES },
  ],
  reviews: [
    { kind: 'line', key: 'heading' },
    {
      kind: 'rows',
      key: 'items',
      label: 'reviews',
      max: 12,
      named: 'author',
      fields: [
        { kind: 'lines', key: 'quote' },
        { kind: 'line', key: 'author' },
        { kind: 'line', key: 'context', optional: true },
        // What a client told the studio comes first: a row that was just added claims nothing about Google.
        { kind: 'choice', key: 'source', options: ['direct', 'google'] },
        {
          kind: 'choice',
          key: 'rating',
          options: ['1', '2', '3', '4', '5'],
          optional: true,
          numeric: true,
        },
      ],
    },
  ],
  'trust-facts': [
    { kind: 'line', key: 'heading', optional: true },
    {
      kind: 'rows',
      key: 'items',
      label: 'facts',
      max: 4,
      named: 'label',
      fields: [
        { kind: 'line', key: 'value', label: 'factValue' },
        { kind: 'line', key: 'label', label: 'factLabel' },
      ],
    },
  ],
  faq: [
    { kind: 'line', key: 'heading' },
    {
      kind: 'rows',
      key: 'items',
      label: 'questions',
      max: 30,
      named: 'question',
      fields: [
        { kind: 'line', key: 'question' },
        { kind: 'formatted', key: 'answer' },
      ],
    },
  ],
  cta: [
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'text', optional: true },
    { kind: 'group', key: 'action', fields: button },
    { kind: 'group', key: 'secondaryAction', fields: button, optional: true },
    { kind: 'day', key: 'showFrom' },
    { kind: 'day', key: 'showUntil' },
  ],
  video: [
    { kind: 'line', key: 'heading', optional: true },
    { kind: 'choice', key: 'provider', options: ['youtube', 'vimeo'] },
    { kind: 'line', key: 'videoId' },
    { kind: 'line', key: 'title', label: 'videoTitle' },
    { kind: 'picture', key: 'poster' },
  ],
  posts: [
    { kind: 'line', key: 'heading', optional: true },
    {
      kind: 'choice',
      key: 'limit',
      options: POST_LIST_SIZES.map(String),
      numeric: true,
    },
  ],
  form: [
    { kind: 'choice', key: 'form', options: ['contact', 'waiting-list'] },
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'intro', optional: true },
    { kind: 'choice', key: 'asks', options: FORM_ASKS },
    { kind: 'lines', key: 'thanks' },
  ],
  booking: [
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'intro', optional: true },
    { kind: 'lines', key: 'thanks' },
  ],
  'voucher-shop': [
    { kind: 'line', key: 'heading' },
    { kind: 'lines', key: 'intro', optional: true },
  ],
} as const satisfies Record<BlockType, readonly FieldSpec[]>;

/** The name a field's label is filed under. */
export const fieldLabel = (field: FieldSpec): string => field.label ?? field.key;

type Fresh = string | { kind: string } | Fresh[] | { [key: string]: Fresh };

/**
 * What a record holds the moment it is added: an empty list where rows go, the
 * first option where one must be chosen, "on request" where a price goes.
 * Never a word: no text is made up for a studio.
 */
export function freshRecord(fields: readonly FieldSpec[]): Record<string, Fresh> {
  const record: Record<string, Fresh> = {};
  for (const field of fields) {
    if (field.kind === 'rows' || field.kind === 'pictures') record[field.key] = [];
    else if (field.kind === 'price') record[field.key] = { kind: 'on-request' };
    else if (field.kind === 'choice' && field.optional !== true) {
      const [first] = field.options;
      if (first !== undefined) record[field.key] = first;
    }
  }
  return record;
}
