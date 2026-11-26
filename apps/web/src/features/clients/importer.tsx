'use client';

import {
  guessColumns,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  parseCsv,
  rowsOf,
  type ImportField,
} from '@studio/core/clients';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { checkImportAction, importAction, undoImportAction, type ImportCheck } from './actions.ts';

const FIELD_LABEL = {
  firstName: 'clients.importFields.firstName',
  lastName: 'clients.importFields.lastName',
  fullName: 'clients.importFields.fullName',
  email: 'clients.importFields.email',
  phone: 'clients.importFields.phone',
  street: 'clients.importFields.street',
  postcode: 'clients.importFields.postcode',
  city: 'clients.importFields.city',
  country: 'clients.importFields.country',
  company: 'clients.importFields.company',
  vatId: 'clients.importFields.vatId',
  notes: 'clients.importFields.notes',
} as const satisfies Record<ImportField, string>;

const STATE_LABEL = {
  new: 'clients.import.states.new',
  known: 'clients.import.states.known',
  repeated: 'clients.import.states.repeated',
  'no-name': 'clients.import.states.noName',
  'email-invalid': 'clients.import.states.emailInvalid',
} as const;

interface Table {
  headings: string[];
  rows: string[][];
}

/**
 * Brings a list of clients in from a CSV file (ADR 0046). The browser reads
 * the file; only its rows are sent. The columns are matched by their headings
 * and can be changed; nothing is written before the person has seen the counts.
 */
export function Importer({ slug }: { slug: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [table, setTable] = useState<Table>();
  const [columns, setColumns] = useState<(ImportField | null)[]>([]);
  const [check, setCheck] = useState<ImportCheck>();
  const [unreadable, setUnreadable] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileHint = t('clients.import.fileHint');
  const rows = () => (table === undefined ? [] : rowsOf(table.rows, columns));

  return (
    <div className="grid gap-6">
      <Field
        id="import-file"
        label={t('clients.import.file')}
        hint={fileHint}
        error={unreadable ? t('clients.import.unreadable') : undefined}
      >
        <Input
          id="import-file"
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-describedby={fieldDescription('import-file', fileHint, unreadable ? 'x' : undefined)}
          onChange={(event) => {
            const file = event.target.files?.[0];
            setCheck(undefined);
            if (file === undefined) return;
            void file.text().then((text) => {
              const [headings, ...body] = parseCsv(text);
              if (headings === undefined || body.length === 0 || body.length > MAX_IMPORT_ROWS) {
                setUnreadable(true);
                setTable(undefined);
                return;
              }
              setUnreadable(false);
              setTable({ headings, rows: body });
              setColumns(guessColumns(headings));
            });
          }}
        />
      </Field>
      {table !== undefined && (
        <fieldset className="grid gap-4">
          <legend className="mb-2 text-lg font-semibold">{t('clients.import.columns')}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {table.headings.map((heading, index) => {
              const id = `import-column-${String(index)}`;
              return (
                <Field key={id} id={id} label={t('clients.import.column', { heading })}>
                  <Select
                    id={id}
                    value={columns[index] ?? ''}
                    onChange={(event) => {
                      const chosen =
                        IMPORT_FIELDS.find((field) => field === event.target.value) ?? null;
                      setColumns((current) =>
                        current.map((field, at) => (at === index ? chosen : field)),
                      );
                      setCheck(undefined);
                    }}
                  >
                    <option value="">{t('clients.import.ignore')}</option>
                    {IMPORT_FIELDS.map((field) => (
                      <option key={field} value={field}>
                        {t(FIELD_LABEL[field])}
                      </option>
                    ))}
                  </Select>
                </Field>
              );
            })}
          </div>
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  setCheck(await checkImportAction(slug, rows()));
                });
              }}
            >
              {t('clients.import.check')}
            </Button>
          </div>
        </fieldset>
      )}
      {check?.status === 'error' && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, check.code)}
        </p>
      )}
      {check?.status === 'done' && (
        <section aria-live="polite" className="grid gap-4">
          <p role="status" className="rounded-md border bg-muted p-4">
            {t('clients.import.counts', check.counts)}
          </p>
          <ul className="divide-y rounded-md border text-sm">
            {check.rows.map((row) => (
              <li key={row.line} className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 px-4 py-2">
                <span className="text-muted-foreground">
                  {t('clients.import.line', { line: row.line })}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{row.name || row.email}</span>
                <span>{t(STATE_LABEL[row.state], { name: row.known?.name ?? '' })}</span>
              </li>
            ))}
          </ul>
          <div>
            <Button
              disabled={pending || check.counts.add === 0}
              onClick={() => {
                startTransition(async () => {
                  const result = await importAction(slug, rows());
                  if (result.status === 'error') {
                    toast.failed(errorText(t, result.code));
                    return;
                  }
                  toast.undoable(t('clients.import.done', { count: result.added }), {
                    label: t('clients.import.undo'),
                    run: () => {
                      void undoImportAction(slug, result.importId).then((undone) => {
                        if (undone.status === 'error') toast.failed(errorText(t, undone.code));
                        else
                          toast.done(
                            t('clients.import.undone', {
                              removed: undone.removed,
                              kept: undone.kept,
                            }),
                          );
                        router.refresh();
                      });
                    },
                  });
                  router.push(`/studio/${slug}/clients` as Route);
                });
              }}
            >
              {t('clients.import.confirm')}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
