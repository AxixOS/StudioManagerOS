'use client';

import { minorToDecimal, parseAmount } from '@studio/core/money';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { useState } from 'react';
import {
  below,
  isRecord,
  textOf,
  useProblem,
  useSetter,
  useSurroundings,
  useWords,
  type Json,
  type Place,
} from './context.tsx';

const KINDS = ['fixed', 'from', 'on-request'] as const;

/**
 * A price: fixed, "from", or on request. The amount is typed the way people
 * write money and kept as whole minor units. While what was typed cannot be
 * read as an amount the working copy has none, and the editor says so: nothing
 * is rounded into place and nothing is guessed.
 */
export function PriceField({
  value,
  place,
  label,
}: {
  value: Json | undefined;
  place: Place;
  label: string;
}) {
  const words = useWords();
  const { currency: studioCurrency } = useSurroundings();
  const set = useSetter(place);
  const price = isRecord(value) ? value : {};
  const kind = textOf(price.kind);
  const currency = textOf(price.currency) || studioCurrency;
  const [typed, setTyped] = useState(() =>
    typeof price.amountMinor === 'number' ? minorToDecimal(price.amountMinor, currency) : '',
  );

  const kindPlace = below(place, 'kind');
  const amountPlace = below(place, 'amountMinor');
  const whole = useProblem(place);
  const kindError = useProblem(kindPlace) ?? whole;
  const amountError = useProblem(amountPlace);
  const amountHint = words('site.editor.price.amountHint');

  const priced = (nextKind: string, text: string): Json => {
    if (nextKind === '') return {};
    if (nextKind === 'on-request') return { kind: nextKind };
    const amountMinor = parseAmount(text, currency);
    return { kind: nextKind, currency, ...(amountMinor === undefined ? {} : { amountMinor }) };
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={kindPlace.id} label={label} error={kindError}>
        <Select
          id={kindPlace.id}
          value={kind}
          onChange={(event) => {
            set(priced(event.target.value, typed));
          }}
          aria-invalid={kindError !== undefined}
          aria-describedby={fieldDescription(kindPlace.id, undefined, kindError)}
        >
          {kind === '' && <option value="">{words('site.editor.noChoice')}</option>}
          {KINDS.map((option) => (
            <option key={option} value={option}>
              {words(`site.editor.priceKinds.${option}`)}
            </option>
          ))}
        </Select>
      </Field>
      {(kind === 'fixed' || kind === 'from') && (
        <Field
          id={amountPlace.id}
          label={words('site.editor.price.amount', { currency })}
          hint={amountHint}
          error={amountError}
        >
          <Input
            id={amountPlace.id}
            inputMode="decimal"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              set(priced(kind, event.target.value));
            }}
            aria-invalid={amountError !== undefined}
            aria-describedby={fieldDescription(amountPlace.id, amountHint, amountError)}
          />
        </Field>
      )}
    </div>
  );
}
