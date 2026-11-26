'use client';

import {
  finishDraft,
  type DraftDocument,
  type EditingSession,
  type FinishedDraft,
} from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposePublishAction } from '../actions.ts';
import { cutVersionAction } from './actions.ts';
import { useWords } from './context.tsx';

/**
 * From the editor to the public, in the steps a person can see:
 *
 *   1. what is still missing is named, and nothing happens
 *   2. what was typed is saved, and a version is cut from the finished page
 *   3. an owner is shown exactly which page, address and version would go live,
 *      and approves it. A team member's part ends after step 2.
 */
export function Publish({
  slug,
  pageId,
  title,
  mayPublish,
  version,
  publishedVersion,
  changed,
  finished,
  session,
  onAsked,
  onCut,
}: {
  slug: string;
  pageId: string;
  title: string;
  mayPublish: boolean;
  /** The page's newest version. */
  version: number;
  publishedVersion: number | null;
  /** Whether something was typed since that version. */
  changed: boolean;
  finished: FinishedDraft;
  session: EditingSession<DraftDocument>;
  /** The person asked to publish: from now on the editor names what is missing. */
  onAsked: () => void;
  onCut: (version: number) => void;
}) {
  const words = useWords();
  const flow = useProposal(slug);
  const [working, setWorking] = useState(false);
  const [errorCode, setErrorCode] = useState<string>();
  const facts = flow.proposal?.facts ?? {};
  const waiting = version !== publishedVersion;

  /** Saves what was typed and cuts a version from it. Answers with its number, or nothing if it could not. */
  const cut = async (): Promise<number | undefined> => {
    if (!changed) return version;
    const saved = await session.flush();
    // A conflict or a refusal is shown where the saving is shown. Nothing is cut past it.
    if (saved.trouble !== null) return undefined;
    // The version is cut from exactly what that save held, not from what the screen
    // showed when the button was pressed: the person may have typed while it saved.
    const ready = finishDraft(saved.document);
    if (!ready.ok) return undefined;
    // No save leaves while the version is cut. One that did would find its working
    // copy gone and look like somebody else's change.
    const release = session.hold();
    try {
      const answer = await cutVersionAction(
        slug,
        { pageId, baseVersion: version, draftRevision: saved.revision },
        ready.document,
      );
      if (answer.status === 'error' || answer.version === undefined) {
        setErrorCode(answer.code ?? 'unexpected');
        return undefined;
      }
      session.cut(saved.edits);
      onCut(answer.version);
      return answer.version;
    } finally {
      release();
    }
  };

  const ask = (): void => {
    onAsked();
    setErrorCode(undefined);
    if (changed && !finished.ok) return;
    setWorking(true);
    void cut()
      .then((ready) => {
        if (ready === undefined) return;
        if (!mayPublish) {
          toast.done(words('site.editor.publish.handedOver', { version: ready }));
          return;
        }
        flow.propose(() => proposePublishAction(slug, pageId, ready));
      })
      .finally(() => {
        setWorking(false);
      });
  };

  const shown = errorCode ?? (flow.proposal === undefined ? flow.errorCode : undefined);
  const nothingToDo = !changed && (!waiting || !mayPublish);

  return (
    <>
      <Button type="button" disabled={working || flow.pending || nothingToDo} onClick={ask}>
        {mayPublish ? words('site.editor.publish.button') : words('site.editor.publish.handOver')}
      </Button>
      {shown !== undefined && (
        <p role="alert" className="basis-full text-right text-sm font-medium text-destructive">
          {errorText(words, shown)}
        </p>
      )}
      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={words('site.pages.confirmPublish.title')}
        description={words('site.pages.confirmPublish.description')}
        facts={[
          { label: words('site.pages.facts.page'), value: facts.page ?? '' },
          { label: words('site.pages.facts.address'), value: facts.address ?? '' },
          { label: words('site.pages.facts.version'), value: facts.version ?? '' },
          {
            label: words('site.pages.facts.replaces'),
            value:
              (facts.replaces ?? '') === ''
                ? words('site.pages.facts.replacesNothing')
                : words('site.pages.facts.replacesVersion', { version: facts.replaces ?? '' }),
          },
        ]}
        confirmLabel={words('site.pages.confirmPublish.approve')}
        cancelLabel={words('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(words, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(words('site.pages.published', { page: title }));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(words('site.editor.publish.kept'));
          });
        }}
      />
    </>
  );
}
