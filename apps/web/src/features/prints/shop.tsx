'use client';

import { minorToDecimal } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { idle, type FormState } from '@/features/shell/form-state.ts';
import { addPrintAction, connectLabAction, updatePrintAction } from './actions.ts';

/** Submits a form by hand, so what was typed stays when the answer is an error. */
function useSubmit(run: (form: FormData) => Promise<FormState>, done: string, reset = false) {
  const t = useTranslations();
  const router = useRouter();
  const [state, setState] = useState<FormState>(idle);
  const [pending, startTransition] = useTransition();
  return {
    state,
    pending,
    onSubmit: (event: React.SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
      event.preventDefault();
      const target = event.currentTarget;
      const form = new FormData(target);
      startTransition(async () => {
        const next = await run(form);
        setState(next);
        if (next.status !== 'done') return;
        if (reset) target.reset();
        toast.done(t(done as never));
        router.refresh();
      });
    },
  };
}

/** The studio's own WHCC account: its state, and a key to connect it with (ADR 0055). */
export function ConnectLab({
  slug,
  status,
  failure,
}: {
  slug: string;
  status: 'connecting' | 'connected' | 'failed' | null;
  failure: string | null;
}) {
  const t = useTranslations();
  const form = useSubmit((data) => connectLabAction(slug, data), 'prints.connect.saved', true);
  const keyError = fieldText(t, form.state.fields?.apiKey);
  return (
    <div className="grid gap-3">
      <p role="status" className="text-sm">
        {status === null
          ? t('prints.connect.none')
          : status === 'connected'
            ? t('prints.connect.connected')
            : status === 'connecting'
              ? t('prints.connect.connecting')
              : failure === 'key_refused'
                ? t('prints.connect.refused')
                : t('prints.connect.unreachable')}
      </p>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
        noValidate
        onSubmit={form.onSubmit}
      >
        <Field
          id="lab-key"
          label={t('prints.connect.key')}
          hint={t('prints.connect.keyHint')}
          error={keyError}
        >
          <Input
            id="lab-key"
            name="apiKey"
            type="password"
            autoComplete="off"
            aria-invalid={keyError !== undefined}
            aria-describedby={fieldDescription('lab-key', t('prints.connect.keyHint'), keyError)}
          />
        </Field>
        <Button type="submit" disabled={form.pending}>
          {status === null ? t('prints.connect.connect') : t('prints.connect.again')}
        </Button>
      </form>
    </div>
  );
}

/** Sells a print of the lab's catalogue in one size, at the studio's own price. */
export function AddPrint({
  slug,
  catalogue,
}: {
  slug: string;
  catalogue: { productRef: string; name: string; sizes: { id: string; label: string }[] }[];
}) {
  const t = useTranslations();
  const form = useSubmit((data) => addPrintAction(slug, data), 'prints.add.saved', true);
  const priceError = fieldText(t, form.state.fields?.priceMinor);
  const nameError = fieldText(t, form.state.fields?.name);
  if (catalogue.length === 0)
    return <p className="text-sm text-muted-foreground">{t('prints.add.noCatalogue')}</p>;
  return (
    <form
      className="grid gap-3 rounded-lg border p-3 sm:grid-cols-4 sm:items-end"
      noValidate
      onSubmit={form.onSubmit}
    >
      <Field id="print-product" label={t('prints.add.product')}>
        <Select id="print-product" name="product">
          {catalogue.flatMap((product) =>
            product.sizes.map((size) => (
              <option
                key={`${product.productRef}|${size.id}`}
                value={`${product.productRef}|${size.id}`}
              >
                {`${product.name} ${size.label}`}
              </option>
            )),
          )}
        </Select>
      </Field>
      <Field id="print-name" label={t('prints.add.name')} error={nameError}>
        <Input
          id="print-name"
          name="name"
          maxLength={80}
          defaultValue={catalogue[0]?.name ?? ''}
          aria-invalid={nameError !== undefined}
          aria-describedby={fieldDescription('print-name', undefined, nameError)}
        />
      </Field>
      <Field id="print-price" label={t('prints.add.price')} error={priceError}>
        <Input
          id="print-price"
          name="price"
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={priceError !== undefined}
          aria-describedby={fieldDescription('print-price', undefined, priceError)}
        />
      </Field>
      <Button type="submit" disabled={form.pending}>
        {t('prints.add.add')}
      </Button>
      {form.state.status === 'error' && priceError === undefined && nameError === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-4">
          {errorText(t, form.state.code)}
        </p>
      )}
    </form>
  );
}

export interface PrintRow {
  id: string;
  name: string;
  sizeLabel: string;
  priceMinor: number;
  labPrice: string | null;
  suggested: string | null;
  onSale: boolean;
}

/** The prints the studio sells, each with the lab's price beside its own, changed in place or removed with Undo. */
export function PrintList({ slug, prints }: { slug: string; prints: PrintRow[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (prints.length === 0)
    return <p className="text-sm text-muted-foreground">{t('prints.list.none')}</p>;
  const change = (
    print: PrintRow,
    next: { price?: string; onSale?: boolean; removed: boolean },
  ) => {
    startTransition(async () => {
      const answer = await updatePrintAction(slug, print.id, {
        name: print.name,
        price: next.price ?? minorToDecimal(print.priceMinor, 'USD'),
        onSale: next.onSale ?? print.onSale,
        removed: next.removed,
      });
      if (answer.status === 'error') {
        toast.failed(errorText(t, answer.code));
        return;
      }
      router.refresh();
      if (next.removed) {
        toast.undoable(t('prints.list.removed', { name: `${print.name} ${print.sizeLabel}` }), {
          label: t('shell.actions.undo'),
          run: () => {
            void updatePrintAction(slug, print.id, {
              name: print.name,
              price: minorToDecimal(print.priceMinor, 'USD'),
              onSale: print.onSale,
              removed: false,
            }).then(() => {
              router.refresh();
            });
          },
        });
      } else {
        toast.done(t('prints.list.saved'));
      }
    });
  };
  return (
    <ul className="grid gap-2">
      {prints.map((print) => (
        <li
          key={print.id}
          className="grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-[1fr_auto_auto] sm:items-center"
        >
          <span>
            <span className="font-medium">{`${print.name} ${print.sizeLabel}`}</span>
            {print.labPrice !== null &&
              ` · ${t('prints.list.lab', { price: print.labPrice, suggested: print.suggested ?? '' })}`}
            {print.onSale ? '' : ` · ${t('prints.list.offSale')}`}
          </span>
          <form
            className="flex items-end gap-2"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const price = new FormData(event.currentTarget).get('price');
              change(print, {
                price: typeof price === 'string' ? price : '',
                removed: false,
              });
            }}
          >
            <Field id={`price-${print.id}`} label={t('prints.list.price')}>
              <Input
                id={`price-${print.id}`}
                name="price"
                inputMode="decimal"
                defaultValue={minorToDecimal(print.priceMinor, 'USD')}
                className="w-28"
              />
            </Field>
            <Button type="submit" variant="outline" size="sm" disabled={pending}>
              {t('prints.list.save')}
            </Button>
          </form>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            aria-label={t('prints.list.removeNamed', { name: `${print.name} ${print.sizeLabel}` })}
            onClick={() => {
              change(print, { removed: true });
            }}
          >
            {t('prints.list.remove')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
