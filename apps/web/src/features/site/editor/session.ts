'use client';

import {
  createEditingSession,
  isDirty,
  type DraftDocument,
  type Editing,
  type EditingSession,
} from '@studio/core/site';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { autosaveAction } from './actions.ts';

export interface PageSession {
  session: EditingSession<DraftDocument>;
  state: Editing<DraftDocument>;
  /** Why the server refused the last save, as a code, while saving is stopped for that reason. */
  refusal: string | undefined;
}

/**
 * One page being edited in this window. The rules of saving are the command
 * layer's (`createEditingSession`, with its own tests); this gives them a real
 * timer and the real save, and keeps the page from closing over unsaved typing.
 */
export function usePageSession(
  slug: string,
  pageId: string,
  initial: { document: DraftDocument; revision: number },
): PageSession {
  const [refusal, setRefusal] = useState<string>();
  const [session] = useState(() =>
    createEditingSession<DraftDocument>({
      document: initial.document,
      revision: initial.revision,
      async save(document, revision) {
        const answer = await autosaveAction(slug, pageId, revision, document);
        if (answer.ok) {
          setRefusal(undefined);
          return { ok: true, revision: answer.revision };
        }
        setRefusal(answer.trouble === 'refused' ? answer.code : undefined);
        return { ok: false, trouble: answer.trouble };
      },
      later(run, ms) {
        const timer = setTimeout(run, ms);
        return () => {
          clearTimeout(timer);
        };
      },
    }),
  );
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);

  useEffect(() => {
    // Closing the tab or the browser over typing that is not saved asks first.
    const warn = (event: BeforeUnloadEvent): void => {
      const now = session.get();
      if (isDirty(now) || now.sending !== null) event.preventDefault();
    };
    // Switching to another tab or app saves at once: a phone may never come back to this one.
    const hidden = (): void => {
      if (document.visibilityState === 'hidden') void session.flush();
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', hidden);
      // Leaving for another screen of the app: what was typed is sent, not dropped.
      void session.flush();
    };
  }, [session]);

  return { session, state, refusal };
}
