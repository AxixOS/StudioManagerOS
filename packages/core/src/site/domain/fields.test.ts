import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { sampleBlocks } from '../../testing/sample-blocks.ts';
import { BLOCK_TYPES, blockSchema, type BlockType } from './blocks.ts';
import { finishDraft } from './draft.ts';
import { BLOCK_FIELDS, fieldLabel, freshRecord, type FieldSpec } from './fields.ts';

/** The record a schema describes, behind "optional" and "a list of". */
function recordOf(schema: z.ZodType): z.ZodObject | undefined {
  if (schema instanceof z.ZodObject) return schema;
  if (schema instanceof z.ZodOptional) return recordOf(schema.unwrap() as z.ZodType);
  if (schema instanceof z.ZodArray) return recordOf(schema.element as z.ZodType);
  return undefined;
}

const schemaOf = (type: BlockType): z.ZodObject => {
  const found = blockSchema.options.find((option) => option.shape.type.value === type);
  if (found === undefined) throw new Error(`No schema for ${type}.`);
  return found;
};

/** Every key a list of fields asks for, with the keys below it: `items`, `items.title`, … */
function asked(fields: readonly FieldSpec[], prefix = ''): string[] {
  return fields.flatMap((field) => {
    const own = `${prefix}${field.key}`;
    const inner = field.kind === 'rows' || field.kind === 'group' ? field.fields : [];
    return [own, ...asked(inner, `${own}.`)];
  });
}

/** The same for a schema, as deep as the fields go: a picture or a price is one thing to the editor. */
function defined(schema: z.ZodObject, fields: readonly FieldSpec[], prefix = ''): string[] {
  return Object.entries(schema.shape).flatMap(([key, value]) => {
    if (prefix === '' && (key === 'type' || key === 'id')) return [];
    const own = `${prefix}${key}`;
    const field = fields.find((candidate) => candidate.key === key);
    const inner = recordOf(value as z.ZodType);
    if (inner === undefined || field === undefined) return [own];
    if (field.kind !== 'rows' && field.kind !== 'group') return [own];
    return [own, ...defined(inner, field.fields, `${own}.`)];
  });
}

describe('what the editor asks for', () => {
  it.each(BLOCK_TYPES)('in a %s block is exactly what the block can hold', (type) => {
    expect(asked(BLOCK_FIELDS[type]).sort()).toEqual(
      defined(schemaOf(type), BLOCK_FIELDS[type]).sort(),
    );
  });

  it.each(BLOCK_TYPES)(
    'marks as optional in a %s block exactly what the block can do without',
    (type) => {
      const shape = schemaOf(type).shape as Record<string, z.ZodType>;
      const fields: readonly FieldSpec[] = BLOCK_FIELDS[type];
      for (const field of fields) {
        const optional = shape[field.key] instanceof z.ZodOptional;
        // A day is always one that can be left out, and a list of rows may simply be empty.
        if (field.kind === 'day' || field.kind === 'rows' || field.kind === 'pictures') continue;
        if (field.kind === 'formatted' || field.kind === 'price') {
          expect(optional, `${type}.${field.key}`).toBe(false);
          continue;
        }
        expect(field.optional === true, `${type}.${field.key}`).toBe(optional);
      }
    },
  );

  it('files two fields under different names where one key means two things', () => {
    const names = BLOCK_TYPES.flatMap((type) =>
      asked(BLOCK_FIELDS[type]).length > 0 ? BLOCK_FIELDS[type].map(fieldLabel) : [],
    );
    expect(names).toContain('videoTitle');
    expect(names).not.toContain('title');
  });
});

describe('a block that was just added', () => {
  it.each(BLOCK_TYPES)('%s holds no made-up word, and says what is missing', (type) => {
    const fresh = { type, id: type, ...freshRecord(BLOCK_FIELDS[type]) };
    expect(JSON.stringify(fresh)).not.toMatch(/"(heading|text|title|label|name|quote)":"/);
    const finished = finishDraft({
      title: 'Page',
      seoTitle: null,
      seoDescription: null,
      blocks: [fresh],
    });
    expect(finished.ok).toBe(false);
  });

  it('becomes a finished block once its fields are filled, with nothing else to add', () => {
    for (const type of BLOCK_TYPES) {
      const filled = { ...freshRecord(BLOCK_FIELDS[type]), ...sampleBlocks[type] };
      const finished = finishDraft({
        title: 'Page',
        seoTitle: null,
        seoDescription: null,
        blocks: [JSON.parse(JSON.stringify(filled)) as Record<string, never>],
      });
      expect(finished, type).toMatchObject({ ok: true });
    }
  });
});
