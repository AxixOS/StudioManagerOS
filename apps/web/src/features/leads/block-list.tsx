'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { addBlockAction, removeBlockAction } from './actions.ts';

const KINDS = ['email', 'domain', 'word'] as const;
type Kind = (typeof KINDS)[number];
const KIND_LABEL = {
  email: 'leads.blocked.kinds.email',
  domain: 'leads.blocked.kinds.domain',
  word: 'leads.blocked.kinds.word',
} as const satisfies Record<Kind, string>;

interface Props {
  slug: string;
  blocks: readonly { id: string; kind: Kind; value: string }[];
  mayEdit: boolean;
}

/**
 * The studio's block list (ADR 0045). A form that meets an entry is dropped
 * without a word; the sender sees the usual thank-you.
 */
export function BlockList({ slug, blocks, mayEdit }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('domain');
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<{ code: string; field?: string }>();
  const [pending, startTransition] = useTransition();
  const valueError = problem?.field === undefined ? undefined : fieldText(t, problem.field);

  return (
    <div className="grid gap-6">
      {mayEdit && (
        <form
          className="grid gap-4 sm:grid-cols-[14rem_1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await addBlockAction(slug, kind, value);
              if (result.status === 'error') {
                const field = result.fields?.value;
                setProblem(
                  field === undefined
                    ? { code: result.code ?? 'unexpected' }
                    : { code: result.code ?? 'unexpected', field },
                );
                return;
              }
              setProblem(undefined);
              toast.done(t('leads.blocked.added', { value: value.trim().toLowerCase() }));
              setValue('');
              router.refresh();
            });
          }}
        >
          <Field id="block-kind" label={t('leads.blocked.kind')}>
            <Select
              id="block-kind"
              value={kind}
              onChange={(event) => {
                setKind(KINDS.find((known) => known === event.target.value) ?? 'domain');
              }}
            >
              {KINDS.map((known) => (
                <option key={known} value={known}>
                  {t(KIND_LABEL[known])}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="block-value" label={t('leads.blocked.value')} error={valueError}>
            <Input
              id="block-value"
              value={value}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => {
                setValue(event.target.value);
              }}
              aria-invalid={valueError !== undefined}
              aria-describedby={fieldDescription('block-value', undefined, valueError)}
            />
          </Field>
          <Button type="submit" disabled={pending || value.trim() === ''}>
            {t('leads.blocked.add')}
          </Button>
          {problem !== undefined && problem.field === undefined && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-3">
              {errorText(t, problem.code)}
            </p>
          )}
        </form>
      )}
      {blocks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('leads.blocked.empty')}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {blocks.map((block) => (
            <li key={block.id} className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1 break-all font-medium">{block.value}</span>
              <span className="text-sm text-muted-foreground">{t(KIND_LABEL[block.kind])}</span>
              {mayEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    startTransition(async () => {
                      const result = await removeBlockAction(slug, block.id);
                      if (result.status === 'error') {
                        toast.failed(errorText(t, result.code));
                        return;
                      }
                      toast.done(t('leads.blocked.removed', { value: block.value }));
                      router.refresh();
                    });
                  }}
                >
                  {t('leads.blocked.remove', { value: block.value })}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
