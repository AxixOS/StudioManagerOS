'use client';

import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import {
  addSourceAction,
  removeSourceAction,
  renameSourceAction,
  restoreSourceAction,
} from './actions.ts';

interface Source {
  id: string;
  name: string;
}

/**
 * Where the studio's enquiries come from (ADR 0045). A campaign tag that names
 * one of these sets an enquiry's source; renaming or removing one leaves the
 * enquiries and clients that carry it as they are.
 */
export function SourceList({
  slug,
  sources,
  mayEdit,
}: {
  slug: string;
  sources: readonly Source[];
  mayEdit: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  const [problem, setProblem] = useState<{ code: string; field?: string }>();
  const [pending, startTransition] = useTransition();
  const nameError = problem?.field === undefined ? undefined : fieldText(t, problem.field);

  const fail = (result: { code?: string; fields?: Record<string, string> }): void => {
    const field = result.fields?.name;
    const code = result.code ?? 'unexpected';
    setProblem(field === undefined ? { code } : { code, field });
  };

  const restore = (source: Source): void => {
    startTransition(async () => {
      const result = await restoreSourceAction(slug, source.id);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.done(t('leads.sources.restored', { name: source.name }));
      router.refresh();
    });
  };

  return (
    <div className="grid gap-6">
      {mayEdit && (
        <form
          className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await addSourceAction(slug, name);
              if (result.status === 'error') {
                fail(result);
                return;
              }
              setProblem(undefined);
              toast.done(t('leads.sources.added', { name: name.trim() }));
              setName('');
              router.refresh();
            });
          }}
        >
          <Field id="source-name" label={t('leads.sources.name')} error={nameError}>
            <Input
              id="source-name"
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
              aria-invalid={nameError !== undefined}
              aria-describedby={fieldDescription('source-name', undefined, nameError)}
            />
          </Field>
          <Button type="submit" disabled={pending || name.trim() === ''}>
            {t('leads.sources.add')}
          </Button>
        </form>
      )}
      {problem !== undefined && problem.field === undefined && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorText(t, problem.code)}
        </p>
      )}
      {sources.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('leads.sources.empty')}</p>
      )}
      <ul className="divide-y rounded-md border empty:hidden">
        {sources.map((source) => (
          <li key={source.id} className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3">
            {renaming?.id === source.id ? (
              <form
                className="flex min-w-0 flex-1 flex-wrap gap-2"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  startTransition(async () => {
                    const result = await renameSourceAction(slug, source.id, renaming.name);
                    if (result.status === 'error') {
                      fail(result);
                      return;
                    }
                    setProblem(undefined);
                    setRenaming(undefined);
                    toast.done(t('leads.sources.renamed', { name: renaming.name.trim() }));
                    router.refresh();
                  });
                }}
              >
                <label htmlFor={`rename-${source.id}`} className="sr-only">
                  {t('leads.sources.newName', { name: source.name })}
                </label>
                <Input
                  id={`rename-${source.id}`}
                  value={renaming.name}
                  maxLength={60}
                  className="min-w-0 flex-1"
                  onChange={(event) => {
                    setRenaming({ id: source.id, name: event.target.value });
                  }}
                />
                <Button type="submit" size="sm" disabled={pending}>
                  {t('shell.actions.save')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRenaming(undefined);
                  }}
                >
                  {t('shell.actions.cancel')}
                </Button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate font-medium">{source.name}</span>
                {mayEdit && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        setRenaming({ id: source.id, name: source.name });
                      }}
                    >
                      {t('leads.sources.rename', { name: source.name })}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        startTransition(async () => {
                          const result = await removeSourceAction(slug, source.id);
                          if (result.status === 'error') {
                            toast.failed(errorText(t, result.code));
                            return;
                          }
                          toast.undoable(t('leads.sources.removed', { name: source.name }), {
                            label: t('shell.actions.undo'),
                            run: () => {
                              restore(source);
                            },
                          });
                          router.refresh();
                        });
                      }}
                    >
                      {t('leads.sources.remove', { name: source.name })}
                    </Button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
