/**
 * What an editor knows about its own saving (ADR 0037).
 *
 * The rule this file exists for: what was typed while a save was on its way is
 * never lost and never counted as saved. The old editor marked the page clean
 * when a save came back, whatever had been typed in between, and a refetch then
 * replaced the typing with what the server had.
 *
 * So the editor counts its own changes. A save remembers the count it holds;
 * when it comes back, exactly that count is saved, and the document on screen
 * is not touched. Nothing here knows a timer, a request or a framework: the
 * screen says what happened and is told what to do next.
 */

/** Why saving has stopped. */
export type Trouble =
  /** The save did not arrive. It is tried again. */
  | 'unreachable'
  /** Somebody else saved the working copy in between. A person decides which side stays. */
  | 'conflict'
  /** The server refused it for another reason: too large, signed out, not allowed. */
  | 'refused';

export interface Editing<Document> {
  /** What the editor shows. Only the person's own typing and their own choices change it. */
  readonly document: Document;
  /** The working copy's revision this editor last saw, or 0 while the page has none. */
  readonly revision: number;
  /** Counts every change made here. */
  readonly edits: number;
  /** The count the last successful save held. */
  readonly savedEdits: number;
  /** The count the save on its way holds, or `null` while none is. */
  readonly sending: number | null;
  readonly trouble: Trouble | null;
}

export type EditingEvent<Document> =
  /** The person changed something. */
  | { type: 'edited'; document: Document }
  /** A save of the document as it is now has left. */
  | { type: 'sent' }
  /** That save arrived, and the working copy is at `revision` now. */
  | { type: 'saved'; revision: number }
  | { type: 'failed'; trouble: Trouble }
  /** Time to try again: by itself after a save did not arrive, or because the person asked to. */
  | { type: 'retried' }
  /** The person took the other side: its document replaces what was typed here. */
  | { type: 'adopted'; document: Document; revision: number }
  /** The person keeps their own side: the next save goes on top of the other's revision. */
  | { type: 'rebased'; revision: number }
  /** A version was cut from the document as it was after `edits` changes. The working copy is gone. */
  | { type: 'cut'; edits: number };

export function startEditing<Document>(document: Document, revision: number): Editing<Document> {
  return { document, revision, edits: 0, savedEdits: 0, sending: null, trouble: null };
}

/** Whether something typed here is not saved yet. */
export const isDirty = (state: Editing<unknown>): boolean => state.edits > state.savedEdits;

/** Whether a save may leave now: something to save, none on its way, nothing in the way. */
export const maySend = (state: Editing<unknown>): boolean =>
  isDirty(state) && state.sending === null && state.trouble === null;

export function editing<Document>(
  state: Editing<Document>,
  event: EditingEvent<Document>,
): Editing<Document> {
  switch (event.type) {
    case 'edited':
      return { ...state, document: event.document, edits: state.edits + 1 };
    case 'sent':
      return maySend(state) ? { ...state, sending: state.edits } : state;
    case 'saved':
      // The document is not touched: whatever was typed since the save left is still
      // there, and still unsaved, because only the count the save held is saved.
      return {
        ...state,
        revision: event.revision,
        savedEdits: state.sending ?? state.savedEdits,
        sending: null,
        trouble: null,
      };
    case 'failed':
      return { ...state, sending: null, trouble: event.trouble };
    case 'retried':
      // A conflict is never retried away: a person decides which side stays.
      return state.trouble === 'unreachable' || state.trouble === 'refused'
        ? { ...state, trouble: null }
        : state;
    case 'adopted':
      return {
        document: event.document,
        revision: event.revision,
        edits: state.edits,
        savedEdits: state.edits,
        sending: null,
        trouble: null,
      };
    case 'rebased':
      // Counted as a change, so a save follows even if nothing was typed since.
      return { ...state, revision: event.revision, edits: state.edits + 1, trouble: null };
    case 'cut':
      return {
        ...state,
        revision: 0,
        savedEdits: Math.max(state.savedEdits, event.edits),
        sending: null,
        trouble: null,
      };
  }
}

/** What the person is told about their work: one word, which the screen puts into a sentence. */
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | Trouble;

export function statusOf(state: Editing<unknown>): SaveStatus {
  if (state.trouble !== null) return state.trouble;
  if (state.sending !== null) return 'saving';
  return isDirty(state) ? 'unsaved' : 'saved';
}

export type SaveResult = { ok: true; revision: number } | { ok: false; trouble: Trouble };

export interface SessionOptions<Document> {
  document: Document;
  revision: number;
  /** Sends one save. It may refuse; if it throws, the save did not arrive. */
  save: (document: Document, revision: number) => Promise<SaveResult>;
  /** Runs `run` after `ms` and returns how to call that off. The screen gives a timer; a test gives its own. */
  later: (run: () => void, ms: number) => () => void;
  /** How long nothing must be typed before a save leaves. */
  idleMs?: number;
  /** How long to wait before trying again after a save did not arrive. */
  retryMs?: number;
}

export interface EditingSession<Document> {
  get: () => Editing<Document>;
  subscribe: (listener: () => void) => () => void;
  /** The person changed something. A save follows once they pause. */
  edit: (document: Document) => void;
  /**
   * Saves at once what is not saved yet, and answers when nothing is on its
   * way any more: everything is saved, or something is in the way.
   */
  flush: () => Promise<Editing<Document>>;
  /**
   * Lets no save leave until the function it answers with is called. For the
   * moment a version is cut: a save that left then would find its working copy
   * gone and look like somebody else's change. Typing goes on and is saved after.
   */
  hold: () => () => void;
  /** The person asks to try again after a save did not arrive or was refused. */
  retry: () => void;
  adopt: (document: Document, revision: number) => void;
  rebase: (revision: number) => void;
  cut: (edits: number) => void;
  /** Ends the session: no timer runs on. A save on its way still arrives. */
  stop: () => void;
}

/**
 * One editor's saving, from the first keystroke to the last save. It holds the
 * state above and decides when a save leaves: once the person pauses, one at a
 * time, and again when more was typed in the meantime.
 */
export function createEditingSession<Document>(
  options: SessionOptions<Document>,
): EditingSession<Document> {
  const { save, later, idleMs = 1500, retryMs = 5000 } = options;
  let state = startEditing(options.document, options.revision);
  let cancel: (() => void) | undefined;
  let onItsWay: Promise<void> | undefined;
  let stopped = false;
  let holds = 0;
  const listeners = new Set<() => void>();

  const apply = (event: EditingEvent<Document>): void => {
    const next = editing(state, event);
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };

  const send = (): void => {
    if (holds > 0 || !maySend(state)) return;
    // Read in the same breath as the count is taken, so the save holds exactly
    // the changes it will be counted for.
    const { document, revision } = state;
    apply({ type: 'sent' });
    onItsWay = save(document, revision)
      .then(
        (result): EditingEvent<Document> =>
          result.ok
            ? { type: 'saved', revision: result.revision }
            : { type: 'failed', trouble: result.trouble },
        (): EditingEvent<Document> => ({ type: 'failed', trouble: 'unreachable' }),
      )
      .then((event) => {
        onItsWay = undefined;
        apply(event);
        plan();
      });
  };

  /** Decides what happens next, after anything that changed the state. */
  function plan(): void {
    cancel?.();
    cancel = undefined;
    if (stopped || holds > 0) return;
    if (maySend(state)) {
      cancel = later(send, idleMs);
    } else if (state.trouble === 'unreachable' && isDirty(state)) {
      cancel = later(() => {
        apply({ type: 'retried' });
        send();
      }, retryMs);
    }
  }

  const change = (event: EditingEvent<Document>): void => {
    apply(event);
    plan();
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    edit: (document) => {
      change({ type: 'edited', document });
    },
    flush: async () => {
      for (;;) {
        cancel?.();
        cancel = undefined;
        send();
        if (onItsWay === undefined) {
          // Nothing left to wait for. A try-again that was waiting keeps waiting.
          plan();
          return state;
        }
        await onItsWay;
      }
    },
    hold: () => {
      holds += 1;
      cancel?.();
      cancel = undefined;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds -= 1;
        plan();
      };
    },
    retry: () => {
      cancel?.();
      cancel = undefined;
      apply({ type: 'retried' });
      send();
    },
    adopt: (document, revision) => {
      change({ type: 'adopted', document, revision });
    },
    rebase: (revision) => {
      change({ type: 'rebased', revision });
    },
    cut: (edits) => {
      change({ type: 'cut', edits });
    },
    stop: () => {
      stopped = true;
      cancel?.();
      cancel = undefined;
    },
  };
}
