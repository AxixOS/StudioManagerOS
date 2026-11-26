'use client';

import { QUESTION_KINDS } from '@studio/core/questionnaires';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { saveQuestionnaireAction, type EditedQuestion } from './actions.ts';

type Row = EditedQuestion & { row: number };

let nextRow = 0;
const rowOf = (question: EditedQuestion): Row => ({ ...question, row: (nextRow += 1) });
const hasOptions = (kind: EditedQuestion['kind']) => kind === 'choice' || kind === 'choices';

/**
 * A questionnaire (ADR 0058): its title, a few words for the client, and its
 * typed questions. A question keeps the key it was made with, whatever moves:
 * the editor sends it back unchanged, and a new question gets one on saving.
 */
export function QuestionnaireEditor({
  slug,
  questionnaire,
}: {
  slug: string;
  questionnaire: { id: string; title: string; intro: string; questions: EditedQuestion[] } | null;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [title, setTitle] = useState(questionnaire?.title ?? '');
  const [intro, setIntro] = useState(questionnaire?.intro ?? '');
  const [rows, setRows] = useState<Row[]>(() => (questionnaire?.questions ?? []).map(rowOf));
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const change = (row: number, patch: Partial<EditedQuestion>) => {
    setRows((current) => current.map((each) => (each.row === row ? { ...each, ...patch } : each)));
  };
  const move = (index: number, by: -1 | 1) => {
    setRows((current) => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      if (moved !== undefined) next.splice(index + by, 0, moved);
      return next;
    });
  };
  const remove = (index: number) => {
    const before = rows;
    setRows(rows.filter((_, at) => at !== index));
    toast.undoable(t('questionnaires.editor.removed'), {
      label: t('shell.actions.undo'),
      run: () => {
        setRows(before);
      },
    });
  };

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const saved = await saveQuestionnaireAction(slug, questionnaire?.id ?? null, {
            title,
            intro,
            questions: rows.map((question) => ({
              ...(question.key === undefined ? {} : { key: question.key }),
              kind: question.kind,
              label: question.label,
              help: question.help,
              required: question.required,
              options: hasOptions(question.kind) ? question.options : [],
            })),
          });
          if (saved.status === 'done' && saved.id !== undefined) {
            setError(undefined);
            toast.done(t('questionnaires.editor.saved'));
            router.push(`/studio/${slug}/questionnaires/${saved.id}`);
            router.refresh();
          } else {
            setError(errorText(t, saved.code));
          }
        });
      }}
    >
      <Field id="questionnaire-title" label={t('questionnaires.editor.title')}>
        <Input
          id="questionnaire-title"
          value={title}
          maxLength={160}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Field>
      <Field
        id="questionnaire-intro"
        label={t('questionnaires.editor.intro')}
        hint={t('questionnaires.editor.introHint')}
      >
        <Textarea
          id="questionnaire-intro"
          value={intro}
          maxLength={2000}
          aria-describedby={fieldDescription(
            'questionnaire-intro',
            t('questionnaires.editor.introHint'),
            undefined,
          )}
          onChange={(event) => {
            setIntro(event.target.value);
          }}
        />
      </Field>
      <ol className="grid gap-4">
        {rows.map((question, index) => {
          const id = `question-${String(question.row)}`;
          return (
            <li key={question.row} className="grid gap-3 rounded-lg border p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                <Field
                  id={`${id}-label`}
                  label={t('questionnaires.editor.question', { number: index + 1 })}
                >
                  <Input
                    id={`${id}-label`}
                    value={question.label}
                    maxLength={300}
                    onChange={(event) => {
                      change(question.row, { label: event.target.value });
                    }}
                  />
                </Field>
                <Field id={`${id}-kind`} label={t('questionnaires.editor.kind')}>
                  <Select
                    id={`${id}-kind`}
                    value={question.kind}
                    onChange={(event) => {
                      change(question.row, { kind: event.target.value as EditedQuestion['kind'] });
                    }}
                  >
                    {QUESTION_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`questionnaires.kinds.${kind}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field id={`${id}-help`} label={t('questionnaires.editor.help')}>
                <Input
                  id={`${id}-help`}
                  value={question.help}
                  maxLength={600}
                  onChange={(event) => {
                    change(question.row, { help: event.target.value });
                  }}
                />
              </Field>
              {hasOptions(question.kind) && (
                <Field
                  id={`${id}-options`}
                  label={t('questionnaires.editor.options')}
                  hint={t('questionnaires.editor.optionsHint')}
                >
                  <Textarea
                    id={`${id}-options`}
                    rows={4}
                    value={question.options.join('\n')}
                    aria-describedby={fieldDescription(
                      `${id}-options`,
                      t('questionnaires.editor.optionsHint'),
                      undefined,
                    )}
                    onChange={(event) => {
                      change(question.row, {
                        options: event.target.value
                          .split('\n')
                          .map((line) => line.trim())
                          .filter((line) => line !== ''),
                      });
                    }}
                  />
                </Field>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={question.required}
                    className="size-4"
                    onChange={(event) => {
                      change(question.row, { required: event.target.checked });
                    }}
                  />
                  {t('questionnaires.editor.required')}
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => {
                    move(index, -1);
                  }}
                >
                  {t('questionnaires.editor.up')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={index === rows.length - 1}
                  onClick={() => {
                    move(index, 1);
                  }}
                >
                  {t('questionnaires.editor.down')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    remove(index);
                  }}
                >
                  {t('questionnaires.editor.remove')}
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setRows([
              ...rows,
              rowOf({ kind: 'short', label: '', help: '', required: false, options: [] }),
            ]);
          }}
        >
          {t('questionnaires.editor.add')}
        </Button>
        <Button type="submit" disabled={pending}>
          {t('questionnaires.editor.save')}
        </Button>
        {error !== undefined && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
