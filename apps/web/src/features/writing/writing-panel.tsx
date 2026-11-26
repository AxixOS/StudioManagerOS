'use client';

import type { WritingDraftDto } from '@studio/core';
import type { Application, Applied, Undone, Written, WritingKind } from '@studio/core/writing';
import { Button } from '@studio/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@studio/ui/card';
import { Field, Select, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import {
  draftsAction,
  markAppliedAction,
  markUndoneAction,
  requestWritingAction,
  writeAgainAction,
} from './actions.ts';
import { DraftCard } from './draft-card.tsx';

/** How often the panel asks again while a version is being written. */
const LOOK_AGAIN_MS = 2000;

export interface WritingPanelProps {
  slug: string;
  pageId: string;
  /** The page's drafts as the server read them when the editor opened. */
  drafts: WritingDraftDto[];
  /** What the page is: the kind of draft offered first. */
  pageKind: 'page' | 'landing' | 'post';
  /** Where a section can go: after how many blocks, and what that place is called. */
  places: { after: number; label: string }[];
  /** Pages in the site's other language that this page can be a translation of. */
  sources: { id: string; title: string; path: string }[];
  /** Adds a version to the page through the editor's own change, and says what it added. */
  apply: (written: Written, after: number | undefined) => Application;
  /** Takes back what applying added, as far as it is still as it was added. */
  undo: (applied: Applied) => Undone;
}

const FIRST_KIND: Record<WritingPanelProps['pageKind'], WritingKind> = {
  page: 'section',
  landing: 'landing-page',
  post: 'blog-post',
};

/**
 * Writing with AI, beside the page (ADR 0061). A draft is asked for here and
 * written by the jobs app; it is shown as plain text until a person applies
 * it, which adds its blocks to the page and offers Undo. Nothing the studio
 * wrote is changed by it.
 */
export function WritingPanel({
  slug,
  pageId,
  drafts: firstDrafts,
  pageKind,
  places,
  sources,
  apply,
  undo,
}: WritingPanelProps) {
  const t = useTranslations();
  const [drafts, setDrafts] = useState<WritingDraftDto[]>(firstDrafts);
  const [kind, setKind] = useState<WritingKind>(FIRST_KIND[pageKind]);
  const [brief, setBrief] = useState('');
  const [after, setAfter] = useState('end');
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const writing = drafts.some((draft) => draft.versions[0]?.status === 'writing');

  const look = useCallback(async () => {
    const answer = await draftsAction(slug, pageId);
    if (answer.drafts !== undefined) setDrafts(answer.drafts);
  }, [slug, pageId]);

  // While a version is being written, the panel asks again every two seconds.
  useEffect(() => {
    if (!writing) return;
    const timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [writing, drafts, look]);

  const replaceDraft = (next: WritingDraftDto | undefined): void => {
    if (next === undefined) return;
    setDrafts((current) => [next, ...current.filter((draft) => draft.id !== next.id)]);
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement, SubmitEvent>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const answer = await requestWritingAction(slug, {
      pageId,
      kind,
      ...(kind === 'translation' ? { sourcePageId: sourceId } : { brief }),
      ...(kind === 'section' && after !== 'end' ? { after: Number(after) } : {}),
    });
    setBusy(false);
    if (answer.draft === undefined) {
      setError(errorText(t, answer.code));
      return;
    }
    replaceDraft(answer.draft);
    setBrief('');
  };

  const onApply = async (draft: WritingDraftDto, version: WritingDraftDto['versions'][number]) => {
    if (version.written === null) return;
    const result = apply(version.written, draft.after ?? undefined);
    if (!result.ok) {
      toast.failed(errorText(t, result.code));
      return;
    }
    setBusy(true);
    const answer = await markAppliedAction(slug, draft.id, version.number, result.applied);
    setBusy(false);
    replaceDraft(answer.draft);
    toast.undoable(t('writing.applied'), {
      label: t('shell.actions.undo'),
      run: () => {
        void onUndo({ ...draft, applied: result.applied, undone: false });
      },
    });
  };

  const onUndo = async (draft: WritingDraftDto) => {
    if (draft.applied === null) return;
    const { kept } = undo(draft.applied);
    setBusy(true);
    const answer = await markUndoneAction(slug, draft.id);
    setBusy(false);
    replaceDraft(answer.draft);
    toast.done(kept > 0 ? t('writing.undoneKept', { count: kept }) : t('writing.undone'));
  };

  const onAgain = async (draft: WritingDraftDto) => {
    setBusy(true);
    const answer = await writeAgainAction(slug, draft.id);
    setBusy(false);
    if (answer.draft === undefined) toast.failed(errorText(t, answer.code));
    replaceDraft(answer.draft);
  };

  const kindLabel = (value: WritingKind): string => {
    switch (value) {
      case 'section':
        return t('writing.kinds.section');
      case 'landing-page':
        return t('writing.kinds.landingPage');
      case 'blog-post':
        return t('writing.kinds.blogPost');
      case 'translation':
        return t('writing.kinds.translation');
    }
  };
  const kinds: WritingKind[] = ['section', 'landing-page', 'blog-post'];
  if (sources.length > 0) kinds.push('translation');

  return (
    <Card aria-labelledby="writing-heading">
      <CardHeader>
        <CardTitle id="writing-heading">{t('writing.heading')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('writing.intro')}</p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
          <Field id="writing-kind" label={t('writing.kind')}>
            <Select
              id="writing-kind"
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as WritingKind);
              }}
            >
              {kinds.map((value) => (
                <option key={value} value={value}>
                  {kindLabel(value)}
                </option>
              ))}
            </Select>
          </Field>
          {kind === 'translation' ? (
            <Field id="writing-source" label={t('writing.source')} hint={t('writing.sourceHint')}>
              <Select
                id="writing-source"
                value={sourceId}
                onChange={(event) => {
                  setSourceId(event.target.value);
                }}
              >
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {`${source.title} (${source.path})`}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field id="writing-brief" label={t('writing.brief')} hint={t('writing.briefHint')}>
              <Textarea
                id="writing-brief"
                rows={3}
                maxLength={1000}
                value={brief}
                onChange={(event) => {
                  setBrief(event.target.value);
                }}
              />
            </Field>
          )}
          {kind === 'section' && (
            <Field id="writing-after" label={t('writing.after')}>
              <Select
                id="writing-after"
                value={after}
                onChange={(event) => {
                  setAfter(event.target.value);
                }}
              >
                <option value="end">{t('writing.atTheEnd')}</option>
                {places.map((place) => (
                  <option key={place.after} value={String(place.after)}>
                    {t('writing.afterBlock', { name: place.label })}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {error !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div>
            <Button
              type="submit"
              disabled={busy || (kind !== 'translation' && brief.trim().length < 3)}
            >
              {t('writing.write')}
            </Button>
          </div>
        </form>

        {drafts.length > 0 && (
          <section aria-labelledby="writing-drafts" className="grid gap-3">
            <h2 id="writing-drafts" className="text-sm font-semibold">
              {t('writing.drafts')}
            </h2>
            {drafts.map((draft) => (
              <DraftCard
                key={draft.id}
                draft={draft}
                title={kindLabel(draft.kind)}
                busy={busy}
                onApply={(version) => void onApply(draft, version)}
                onAgain={() => void onAgain(draft)}
                onUndo={() => void onUndo(draft)}
              />
            ))}
          </section>
        )}
      </CardContent>
    </Card>
  );
}
