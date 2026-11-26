'use client';

import type { WritingDraftDto } from '@studio/core';
import type { Written } from '@studio/core/writing';
import { Button } from '@studio/ui/button';
import { useTranslations } from 'next-intl';

type Version = WritingDraftDto['versions'][number];

interface TextNode {
  type?: string;
  text?: string;
  content?: TextNode[];
}

const wordsOf = (node: TextNode): string => node.text ?? (node.content ?? []).map(wordsOf).join('');

/** What a version would add, as plain lines: each block's heading and text. Never drawn as HTML. */
function linesOf(written: Written): { heading: boolean; text: string }[] {
  const lines: { heading: boolean; text: string }[] = [];
  for (const block of written.blocks) {
    if (typeof block.heading === 'string') lines.push({ heading: true, text: block.heading });
    if (typeof block.text === 'string') lines.push({ heading: false, text: block.text });
    const body = block.body as TextNode | undefined;
    for (const node of body?.content ?? []) {
      const text = wordsOf(node).trim();
      if (text !== '') lines.push({ heading: node.type === 'heading', text });
    }
  }
  return lines;
}

export interface DraftCardProps {
  draft: WritingDraftDto;
  title: string;
  busy: boolean;
  onApply: (version: Version) => void;
  onAgain: () => void;
  onUndo: () => void;
}

/** One draft: its newest version, what it would add or why it holds nothing, and what can be done with it. */
export function DraftCard({ draft, title, busy, onApply, onAgain, onUndo }: DraftCardProps) {
  const t = useTranslations();
  /** One code of the guard, as a sentence. The code carries what was found after its colon. */
  const problemText = (code: string): string => {
    const [kind = '', value = ''] = code.split(/:(.*)/su);
    switch (kind) {
      case 'number':
        return t('writing.problems.number', { value });
      case 'claim':
        return value === ''
          ? t('writing.problems.claimAdded')
          : t('writing.problems.claim', { value });
      case 'testimonial':
        return t('writing.problems.testimonial');
      case 'voice':
        return value === 'we' ? t('writing.problems.voiceWe') : t('writing.problems.voiceI');
      case 'empty':
        return t('writing.problems.empty');
      case 'missing':
        return t('writing.problems.missing');
      case 'untranslated':
        return t('writing.problems.untranslated');
      case 'source_changed':
        return t('writing.problems.sourceChanged');
      default:
        return t('writing.problems.shape');
    }
  };

  /** Why a version holds nothing to apply. */
  const failureText = (failure: string | null): string => {
    switch (failure) {
      case 'guard':
        return t('writing.failures.guard');
      case 'allowance_used':
        return t('writing.failures.allowanceUsed');
      case 'refused':
        return t('writing.failures.refused');
      case 'max_tokens':
        return t('writing.failures.tooLong');
      case 'page_gone':
      case 'source_gone':
        return t('writing.failures.gone');
      case 'nothing_to_translate':
        return t('writing.failures.nothingToTranslate');
      default:
        return t('writing.failures.error');
    }
  };

  const [newest] = draft.versions;
  if (newest === undefined) return null;
  const applied = draft.applied !== null && !draft.undone;
  const lines = newest.written === null ? [] : linesOf(newest.written);
  const fields = newest.written?.fields ?? {};

  return (
    <article
      aria-labelledby={`draft-${draft.id}`}
      data-draft={newest.status}
      className="grid gap-3 rounded-md border p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`draft-${draft.id}`} className="font-medium">
          {title}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t('writing.version', { number: newest.number, count: draft.versions.length })}
        </span>
      </div>
      {draft.brief !== null && (
        <p className="text-sm text-muted-foreground">
          {t('writing.asked', { brief: draft.brief })}
        </p>
      )}

      {newest.status === 'writing' && (
        <p role="status" className="text-sm">
          {t('writing.writing')}
        </p>
      )}

      {newest.status === 'failed' && (
        <div className="grid gap-1 text-sm">
          <p className="font-medium">{failureText(newest.failure)}</p>
          {newest.problems.length > 0 && (
            <ul className="list-disc ps-5">
              {newest.problems.map((code) => (
                <li key={code}>{problemText(code)}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {newest.status === 'ready' && (
        <div className="grid gap-2 rounded-md bg-muted/40 p-3 text-sm" data-written>
          {lines.map((line, at) =>
            line.heading ? (
              <p key={at} className="font-semibold">
                {line.text}
              </p>
            ) : (
              <p key={at}>{line.text}</p>
            ),
          )}
          {fields.title !== undefined && (
            <p className="text-muted-foreground">
              {t('writing.fieldTitle', { value: fields.title })}
            </p>
          )}
          {fields.seoDescription !== undefined && (
            <p className="text-muted-foreground">
              {t('writing.fieldDescription', { value: fields.seoDescription })}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {newest.status === 'ready' && !applied && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              onApply(newest);
            }}
          >
            {t('writing.apply')}
          </Button>
        )}
        {applied && (
          <Button type="button" variant="outline" disabled={busy} onClick={onUndo}>
            {t('writing.undo')}
          </Button>
        )}
        {newest.status !== 'writing' && !applied && (
          <Button type="button" variant="outline" disabled={busy} onClick={onAgain}>
            {t('writing.again')}
          </Button>
        )}
      </div>
      {applied && (
        <p className="text-sm text-muted-foreground">
          {t('writing.appliedNote', { number: draft.appliedVersion ?? newest.number })}
        </p>
      )}
    </article>
  );
}
