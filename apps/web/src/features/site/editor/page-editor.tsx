'use client';

import type { AssetDto, PageDraftDto, WritingDraftDto } from '@studio/core';
import { finishDraft, isDirty, toDraft, updateDraft, type DraftDocument } from '@studio/core/site';
import { applyWriting, undoWriting } from '@studio/core/writing';
import { Button } from '@studio/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@studio/ui/card';
import { Field, fieldDescription, Input, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { discardDraftAction, openDraftAction, picturesAction } from './actions.ts';
import { WritingPanel } from '@/features/writing/writing-panel.tsx';
import { BlockList, blockName } from './block-list.tsx';
import {
  EditorProvider,
  problemsByPlace,
  textOf,
  useProblem,
  useSetter,
  useWords,
  type EditorSurroundings,
  type LinkTarget,
  type Place,
} from './context.tsx';
import { History } from './history.tsx';
import { Preview } from './preview.tsx';
import { Publish } from './publish.tsx';
import { Conflict, SaveStatus } from './save-status.tsx';
import { usePageSession } from './session.ts';

export interface PageEditorProps {
  slug: string;
  page: PageDraftDto;
  mayPublish: boolean;
  links: LinkTarget[];
  pictures: AssetDto[];
  mediaUrl: string;
  currency: string;
  /** What the page is: a page of the site, a landing page or a blog post. */
  pageKind: 'page' | 'landing' | 'post';
  /** Pages in the site's other language that a draft of this one can be translated from. */
  translationSources: { id: string; title: string; path: string }[];
  /** The page's AI drafts, newest first. */
  writingDrafts: WritingDraftDto[];
}

/** The page's own name and what search engines are told. Plain text, so plain fields. */
function PageField({
  name,
  value,
  lines = false,
}: {
  name: 'title' | 'seoTitle' | 'seoDescription';
  value: string;
  lines?: boolean;
}) {
  const words = useWords();
  const place: Place = { path: [name], id: `page-${name}` };
  const set = useSetter(place);
  const error = useProblem(place);
  const hint = words(`site.editor.pageHints.${name}`);
  const shared = {
    id: place.id,
    value,
    'aria-invalid': error !== undefined,
    'aria-describedby': fieldDescription(place.id, hint, error),
  };
  return (
    <Field id={place.id} label={words(`site.editor.pageFields.${name}`)} hint={hint} error={error}>
      {lines ? (
        <Textarea
          {...shared}
          onChange={(event) => {
            set(event.target.value);
          }}
        />
      ) : (
        <Input
          {...shared}
          onChange={(event) => {
            set(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/**
 * One page of the studio's site, being written (ADR 0037). What is typed is
 * saved into the page's working copy by itself; publishing is the approved step
 * it always was, on a version that is cut the moment the person asks for it.
 */
export function PageEditor({
  slug,
  page,
  mayPublish,
  links,
  pictures: firstPictures,
  mediaUrl,
  currency,
  pageKind,
  translationSources,
  writingDrafts,
}: PageEditorProps) {
  const words = useWords();
  const { session, state, refusal } = usePageSession(slug, page.pageId, page);
  const [version, setVersion] = useState(page.version);
  const [pictures, setPictures] = useState(firstPictures);
  // Counts every time the page was replaced as a whole: the fields are drawn afresh then,
  // because some of them keep what is being typed and would show the old page.
  const [replaced, setReplaced] = useState(0);
  // Problems are named from the moment the person asks to publish, not while they are still writing.
  const [asked, setAsked] = useState(false);

  const { document } = state;
  const finished = useMemo(() => finishDraft(document), [document]);
  const problems = useMemo(
    () => problemsByPlace(asked && !finished.ok ? finished.issues : []),
    [asked, finished],
  );

  const replace = (next: DraftDocument): void => {
    session.edit(next);
    setReplaced((count) => count + 1);
  };
  /** Says what happened and offers the page back as it was just before. */
  const undoable = (message: string, before: DraftDocument): void => {
    toast.undoable(message, {
      label: words('shell.actions.undo'),
      run: () => {
        replace(before);
      },
    });
  };

  const surroundings: EditorSurroundings = {
    slug,
    update: (path, change) => {
      session.edit(updateDraft(session.get().document, path, change));
    },
    problems,
    pictures: new Map(pictures.map((asset) => [asset.ref, asset])),
    mediaUrl,
    links,
    anchors: document.blocks.map((block) => textOf(block.id)).filter((id) => id !== ''),
    currency,
    refreshPictures: () => {
      void picturesAction(slug).then((answer) => {
        if (answer.pictures !== undefined) setPictures(answer.pictures);
      });
    },
  };

  /** The page as the server holds it now, with the other side's typing if there is any. */
  const reload = async (): Promise<PageDraftDto | undefined> => {
    const answer = await openDraftAction(slug, page.pageId);
    if (answer.page === undefined) toast.failed(errorText(words, answer.code));
    return answer.page;
  };

  const discard = async (): Promise<void> => {
    const before = session.get().document;
    const flushed = await session.flush();
    if (flushed.revision > 0) {
      const answer = await discardDraftAction(slug, page.pageId, flushed.revision);
      if (answer.status === 'error') {
        toast.failed(errorText(words, answer.code));
        return;
      }
    }
    const newest = await reload();
    if (newest === undefined) return;
    session.adopt(newest.document, newest.revision);
    setVersion(newest.version);
    setReplaced((count) => count + 1);
    setAsked(false);
    undoable(words('site.editor.discard.done'), before);
  };

  const changed = state.revision > 0 || isDirty(state);

  return (
    <EditorProvider value={surroundings}>
      {/* The form and the page side by side need more room than the other screens of the admin. */}
      <div data-wide className="page-editor grid grid-cols-1 gap-6">
        <div className="grid gap-4">
          <Link
            href={`/studio/${slug}/setup/website`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {words('site.editor.back')}
          </Link>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid gap-1">
              <h1 className="text-3xl font-semibold tracking-tight">
                {document.title.trim() || words('site.editor.untitled')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {words('site.editor.where', {
                  path: page.path,
                  language: words(`shell.languages.${page.locale}`),
                })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SaveStatus
                state={state}
                refusal={refusal}
                onRetry={() => {
                  session.retry();
                }}
              />
              <History
                slug={slug}
                pageId={page.pageId}
                onRestore={(restored, number) => {
                  const before = session.get().document;
                  replace(toDraft(restored));
                  undoable(words('site.editor.history.restored', { version: number }), before);
                }}
              />
              {changed && (
                <Button type="button" variant="outline" onClick={() => void discard()}>
                  {words('site.editor.discard.button')}
                </Button>
              )}
              <Publish
                slug={slug}
                pageId={page.pageId}
                title={document.title}
                mayPublish={mayPublish}
                version={version}
                publishedVersion={page.publishedVersion}
                changed={changed}
                finished={finished}
                session={session}
                onAsked={() => {
                  setAsked(true);
                }}
                onCut={(next) => {
                  setVersion(next);
                  setAsked(false);
                }}
              />
            </div>
          </div>
        </div>

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]">
          <div className="grid gap-4">
            <div key={replaced} className="grid gap-4">
              {asked && !finished.ok && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive p-3 text-sm font-medium"
                >
                  {words('site.editor.publish.missing', { count: finished.issues.length })}
                </p>
              )}
              <Card aria-labelledby="page-settings">
                <CardHeader>
                  <CardTitle id="page-settings">{words('site.editor.pageHeading')}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <PageField name="title" value={document.title} />
                  <PageField name="seoTitle" value={document.seoTitle ?? ''} />
                  <PageField name="seoDescription" value={document.seoDescription ?? ''} lines />
                </CardContent>
              </Card>
              <BlockList
                blocks={document.blocks}
                onRemoving={(name) => {
                  undoable(words('site.editor.removed', { name }), session.get().document);
                }}
              />
            </div>
            {/* An AI draft is added through the editor's own change, against the page as it is now (ADR 0061).
                It stands outside the part drawn afresh when the page is replaced, so its drafts stay. */}
            <WritingPanel
              slug={slug}
              pageId={page.pageId}
              drafts={writingDrafts}
              pageKind={pageKind}
              places={document.blocks.map((block, at) => ({
                after: at + 1,
                label: blockName(words, block),
              }))}
              sources={translationSources}
              apply={(written, after) => {
                const result = applyWriting(session.get().document, written, after);
                if (result.ok) replace(result.document);
                return result;
              }}
              undo={(applied) => {
                const result = undoWriting(session.get().document, applied);
                replace(result.document);
                return result;
              }}
            />
          </div>
          <Preview
            slug={slug}
            pageId={page.pageId}
            stamp={`${version}-${state.revision}`}
            ready={finished.ok}
            missing={finished.ok ? 0 : finished.issues.length}
          />
        </div>

        <Conflict
          open={state.trouble === 'conflict'}
          onMine={async () => {
            const theirs = await reload();
            if (theirs === undefined) return;
            setVersion(theirs.version);
            session.rebase(theirs.revision);
          }}
          onTheirs={async () => {
            const theirs = await reload();
            if (theirs === undefined) return;
            setVersion(theirs.version);
            session.adopt(theirs.document, theirs.revision);
            setReplaced((count) => count + 1);
          }}
        />
      </div>
    </EditorProvider>
  );
}
