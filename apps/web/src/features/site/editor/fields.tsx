'use client';

import { fieldLabel, freshRecord, type FieldSpec } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  below,
  isRecord,
  listOf,
  textOf,
  useProblem,
  useSetter,
  useSurroundings,
  useWords,
  type Json,
  type JsonRecord,
  type Place,
} from './context.tsx';
import { FormattedField } from './formatted-field.tsx';
import { PictureField, PicturesField } from './picture-field.tsx';
import { PriceField } from './price-field.tsx';

interface FieldProps<Spec extends FieldSpec = FieldSpec> {
  field: Spec;
  value: Json | undefined;
  place: Place;
  label: string;
  hint: string | undefined;
}

type Of<Kind extends FieldSpec['kind']> = Extract<FieldSpec, { kind: Kind }>;

/** One line or a few lines of plain text, or where a link leads. */
function TextField({ field, value, place, label, hint }: FieldProps) {
  const { links, anchors } = useSurroundings();
  const set = useSetter(place);
  const error = useProblem(place);
  const shared = {
    id: place.id,
    value: textOf(value),
    'aria-invalid': error !== undefined,
    'aria-describedby': fieldDescription(place.id, hint, error),
  };
  const listId = `${place.id}-targets`;
  return (
    <Field id={place.id} label={label} hint={hint} error={error}>
      {field.kind === 'lines' ? (
        <Textarea
          {...shared}
          onChange={(event) => {
            set(event.target.value);
          }}
        />
      ) : (
        <Input
          {...shared}
          {...(field.kind === 'link'
            ? { list: listId, autoComplete: 'off', spellCheck: false }
            : {})}
          onChange={(event) => {
            set(event.target.value);
          }}
        />
      )}
      {field.kind === 'link' && (
        // The pages of the site and the sections of this page, offered while typing.
        <datalist id={listId}>
          {links.map((link) => (
            <option key={link.path} value={link.path} label={link.title} />
          ))}
          {anchors.map((anchor) => (
            <option key={anchor} value={`#${anchor}`} />
          ))}
        </datalist>
      )}
    </Field>
  );
}

function ChoiceField({ field, value, place, label, hint }: FieldProps<Of<'choice'>>) {
  const words = useWords();
  const set = useSetter(place);
  const error = useProblem(place);
  const chosen = typeof value === 'number' ? String(value) : textOf(value);
  return (
    <Field id={place.id} label={label} hint={hint} error={error}>
      <Select
        id={place.id}
        value={chosen}
        onChange={(event) => {
          const next = event.target.value;
          if (next === '') set(undefined);
          else set(field.numeric === true ? Number(next) : next);
        }}
        aria-invalid={error !== undefined}
        aria-describedby={fieldDescription(place.id, hint, error)}
      >
        {(field.optional === true || chosen === '') && (
          <option value="">{words('site.editor.noChoice')}</option>
        )}
        {field.options.map((option) => (
          <option key={option} value={option}>
            {words(`site.editor.options.${field.key}-${option}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function DayField({ value, place, label, hint }: FieldProps) {
  const set = useSetter(place);
  const error = useProblem(place);
  return (
    <Field id={place.id} label={label} hint={hint} error={error}>
      <Input
        id={place.id}
        type="date"
        value={textOf(value)}
        onChange={(event) => {
          set(event.target.value === '' ? undefined : event.target.value);
        }}
        aria-invalid={error !== undefined}
        aria-describedby={fieldDescription(place.id, hint, error)}
      />
    </Field>
  );
}

/** Fields that are stored together, like a button's label and its link. */
function GroupField({ field, value, place, label, hint }: FieldProps<Of<'group'>>) {
  const error = useProblem(place);
  return (
    <fieldset className="grid gap-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {hint !== undefined && <p className="text-sm text-muted-foreground">{hint}</p>}
      {error !== undefined && <p className="text-sm font-medium text-destructive">{error}</p>}
      <Fields fields={field.fields} value={isRecord(value) ? value : {}} place={place} />
    </fieldset>
  );
}

let lastRowName = 0;
const rowNames = (count: number): number[] => Array.from({ length: count }, () => ++lastRowName);

/** Rows a person adds, orders and removes: questions, services, the lines of a price list. */
function RowsField({ field, value, place, label, hint }: FieldProps<Of<'rows'>>) {
  const words = useWords();
  const { update } = useSurroundings();
  const error = useProblem(place);
  const rows = listOf(value);

  // A name for each row that stays with the row when rows are moved or removed.
  // Rows have no name in the page itself, and some fields (formatted text, an
  // amount) hold what is being typed: without this, removing the second question
  // would leave its text standing in the third one's place.
  const [names, setNames] = useState(() => rowNames(rows.length));
  if (names.length !== rows.length) {
    // The list changed from outside: every row is drawn afresh.
    setNames(rowNames(rows.length));
  }

  const change = (
    order: (list: readonly number[]) => number[],
    next: (list: Json[]) => Json[],
  ): void => {
    setNames(order);
    update(place.path, (current) => next(listOf(current)));
  };
  const moved =
    <Item,>(from: number, to: number) =>
    (list: readonly Item[]): Item[] => {
      const next = [...list];
      const [item] = next.splice(from, 1);
      if (item !== undefined) next.splice(to, 0, item);
      return next;
    };
  const without =
    <Item,>(at: number) =>
    (list: readonly Item[]): Item[] =>
      list.filter((_, index) => index !== at);

  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-medium">{label}</legend>
      {hint !== undefined && <p className="text-sm text-muted-foreground">{hint}</p>}
      {error !== undefined && <p className="text-sm font-medium text-destructive">{error}</p>}
      {rows.length > 0 && (
        <ol className="grid gap-3">
          {rows.map((row, index) => {
            const record = isRecord(row) ? row : {};
            const name =
              textOf(record[field.named]).trim() ||
              words('site.editor.rows.unnamed', { number: index + 1 });
            return (
              <li key={names[index] ?? -index} className="grid gap-3 rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium text-muted-foreground">{name}</p>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === 0}
                      aria-label={words('site.editor.rows.up', { name })}
                      onClick={() => {
                        change(moved(index, index - 1), moved(index, index - 1));
                      }}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === rows.length - 1}
                      aria-label={words('site.editor.rows.down', { name })}
                      onClick={() => {
                        change(moved(index, index + 1), moved(index, index + 1));
                      }}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={words('site.editor.rows.remove', { name })}
                      onClick={() => {
                        change(without(index), without(index));
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </div>
                <Fields fields={field.fields} value={record} place={below(place, index)} />
              </li>
            );
          })}
        </ol>
      )}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rows.length >= field.max}
          onClick={() => {
            change(
              (list) => [...list, ...rowNames(1)],
              (list) => [...list, freshRecord(field.fields)],
            );
          }}
        >
          <Plus aria-hidden />
          {words('site.editor.rows.add', { label })}
        </Button>
      </div>
    </fieldset>
  );
}

function OneField({ field, value, place }: Pick<FieldProps, 'field' | 'value' | 'place'>) {
  const words = useWords();
  const name = fieldLabel(field);
  const title = words(`site.editor.fields.${name}`);
  const hintKey = `site.editor.hints.${name}`;
  const optional = 'optional' in field && field.optional === true;
  const props = {
    value,
    place,
    label: optional ? words('site.editor.optional', { label: title }) : title,
    hint: words.has(hintKey) ? words(hintKey) : undefined,
  };
  switch (field.kind) {
    case 'line':
    case 'lines':
    case 'link':
      return <TextField {...props} field={field} />;
    case 'day':
      return <DayField {...props} field={field} />;
    case 'choice':
      return <ChoiceField {...props} field={field} />;
    case 'group':
      return <GroupField {...props} field={field} />;
    case 'rows':
      return <RowsField {...props} field={field} />;
    case 'formatted':
      return <FormattedField {...props} headings={field.headings === true} />;
    case 'picture':
      return <PictureField {...props} optional={optional} />;
    case 'pictures':
      return <PicturesField {...props} max={field.max} />;
    case 'price':
      return <PriceField {...props} />;
  }
}

/** The fields of one record of a working copy: a block, a row, or a group. */
export function Fields({
  fields,
  value,
  place,
}: {
  fields: readonly FieldSpec[];
  value: JsonRecord;
  place: Place;
}) {
  return (
    <>
      {fields.map((field) => (
        <OneField
          key={field.key}
          field={field}
          value={value[field.key]}
          place={below(place, field.key)}
        />
      ))}
    </>
  );
}
