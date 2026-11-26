'use client';

import { Button } from '@studio/ui/button';
import { Input, Label, Select } from '@studio/ui/form';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { TypedLine } from './actions.ts';

const percent = (bp: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(bp / 100) + ' %';

/**
 * The lines of a draft, as typed. Amounts and quantities stay text until the
 * server reads them (`parseAmount`, `parseQuantity`), so nothing typed is
 * rounded on the way. A line that is taken away can be put back.
 */
export function DraftLines({
  lines,
  onChange,
  rates,
  charged,
  locale,
  problems,
  services,
}: {
  lines: TypedLine[];
  onChange: (lines: TypedLine[], removed?: { line: TypedLine; at: number }) => void;
  rates: readonly number[];
  /** False where no VAT is charged: the rate is not asked for. */
  charged: boolean;
  locale: string;
  problems: Record<string, string | undefined>;
  /** The studio's price list: a service is added as a line with its name and price. */
  services: readonly { id: string; name: string; unitPrice: string }[];
}) {
  const t = useTranslations();
  const change = (index: number, patch: Partial<TypedLine>) => {
    onChange(lines.map((line, at) => (at === index ? { ...line, ...patch } : line)));
  };
  const standard = rates[0] ?? 0;

  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="mb-2 text-base font-medium">{t('invoicing.editor.lines')}</legend>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="pb-2 font-medium">
                {t('invoicing.editor.description')}
              </th>
              <th scope="col" className="w-20 pb-2 font-medium">
                {t('invoicing.editor.quantity')}
              </th>
              <th scope="col" className="w-28 pb-2 font-medium">
                {t('invoicing.editor.unitPrice')}
              </th>
              {charged && (
                <th scope="col" className="w-28 pb-2 font-medium">
                  {t('invoicing.editor.rate')}
                </th>
              )}
              <th scope="col" className="w-24 pb-2 font-medium">
                {t('invoicing.editor.lineDiscount')}
              </th>
              <th scope="col" className="w-10 pb-2">
                <span className="sr-only">{t('invoicing.editor.removeColumn')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const at = (field: string) => problems[`lines.${String(index)}.${field}`];
              const number = String(index + 1);
              return (
                <tr key={index} className="align-top">
                  <td className="py-1 pr-2">
                    <Input
                      aria-label={t('invoicing.editor.descriptionOf', { number })}
                      value={line.description}
                      maxLength={500}
                      aria-invalid={at('description') !== undefined}
                      onChange={(event) => {
                        change(index, { description: event.target.value });
                      }}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <Input
                      aria-label={t('invoicing.editor.quantityOf', { number })}
                      value={line.quantity}
                      inputMode="decimal"
                      aria-invalid={at('quantity') !== undefined}
                      onChange={(event) => {
                        change(index, { quantity: event.target.value });
                      }}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <Input
                      aria-label={t('invoicing.editor.unitPriceOf', { number })}
                      value={line.unitPrice}
                      inputMode="decimal"
                      aria-invalid={at('unitPrice') !== undefined}
                      onChange={(event) => {
                        change(index, { unitPrice: event.target.value });
                      }}
                    />
                  </td>
                  {charged && (
                    <td className="py-1 pr-2">
                      <Select
                        aria-label={t('invoicing.editor.rateOf', { number })}
                        value={String(line.rateBp)}
                        aria-invalid={at('rateBp') !== undefined}
                        onChange={(event) => {
                          change(index, { rateBp: Number(event.target.value) });
                        }}
                      >
                        {rates.map((rate) => (
                          <option key={rate} value={String(rate)}>
                            {percent(rate, locale)}
                          </option>
                        ))}
                      </Select>
                    </td>
                  )}
                  <td className="py-1 pr-2">
                    <Input
                      aria-label={t('invoicing.editor.lineDiscountOf', { number })}
                      value={line.discount}
                      inputMode="decimal"
                      aria-invalid={at('discount') !== undefined}
                      onChange={(event) => {
                        change(index, { discount: event.target.value });
                      }}
                    />
                  </td>
                  <td className="py-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t('invoicing.editor.removeLine', { number })}
                      onClick={() => {
                        onChange(
                          lines.filter((_, at) => at !== index),
                          { line, at: index },
                        );
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onChange([
              ...lines,
              { description: '', quantity: '1', unitPrice: '', rateBp: standard, discount: '' },
            ]);
          }}
        >
          <Plus aria-hidden="true" />
          {t('invoicing.editor.addLine')}
        </Button>
        {services.length > 0 && (
          <div className="grid gap-1">
            <Label htmlFor="from-price-list">{t('invoicing.editor.fromPriceList')}</Label>
            <Select
              id="from-price-list"
              value=""
              onChange={(event) => {
                const service = services.find((each) => each.id === event.target.value);
                if (service === undefined) return;
                onChange([
                  ...lines,
                  {
                    description: service.name,
                    quantity: '1',
                    unitPrice: service.unitPrice,
                    rateBp: standard,
                    discount: '',
                  },
                ]);
              }}
            >
              <option value="">{t('invoicing.editor.choosePrice')}</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.unitPrice === ''
                    ? service.name
                    : `${service.name} · ${service.unitPrice}`}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
    </fieldset>
  );
}
