import { describe, expect, it } from 'vitest';
import {
  createEditingSession,
  editing,
  isDirty,
  maySend,
  startEditing,
  statusOf,
  type SaveResult,
} from './editing.ts';

/** A timer the test turns by hand, and a server whose answers the test decides. */
function bench(initial = '', revision = 0) {
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const sent: { document: string; revision: number; answer: (result: SaveResult) => void }[] = [];
  let unreachable = false;

  const session = createEditingSession<string>({
    document: initial,
    revision,
    save: (document, sentRevision) =>
      new Promise<SaveResult>((resolve, reject) => {
        if (unreachable) {
          reject(new Error('offline'));
          return;
        }
        sent.push({ document, revision: sentRevision, answer: resolve });
      }),
    later: (run, ms) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => {
        timer.off = true;
      };
    },
  });

  return {
    session,
    sent,
    /** Lets the waiting timer run, as if its time had passed. */
    tick: async (): Promise<number | undefined> => {
      const timer = timers.findLast((candidate) => !candidate.off);
      if (timer === undefined) return undefined;
      timer.off = true;
      timer.run();
      await settle();
      return timer.ms;
    },
    waiting: () => timers.filter((timer) => !timer.off).length,
    /** The server answers the oldest save that is on its way. */
    answer: async (result: SaveResult): Promise<void> => {
      const save = sent.find((candidate) => !answered.has(candidate));
      if (save === undefined) throw new Error('No save is on its way.');
      answered.add(save);
      save.answer(result);
      await settle();
    },
    cutConnection: (off: boolean): void => {
      unreachable = off;
    },
  };
}

const answered = new WeakSet<object>();
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

describe('typing while a save is on its way', () => {
  it('is never lost and never counted as saved: the next save holds it', async () => {
    const { session, sent, tick, answer } = bench('');
    session.edit('Wir fotografieren');
    await tick();
    expect(sent).toHaveLength(1);
    expect(statusOf(session.get())).toBe('saving');

    // The save is on its way, and the person types on.
    session.edit('Wir fotografieren Familien');
    session.edit('Wir fotografieren Familien in Wien.');
    await answer({ ok: true, revision: 1 });

    // What the old editor got wrong: the page is not clean, and the text was not replaced.
    expect(session.get().document).toBe('Wir fotografieren Familien in Wien.');
    expect(isDirty(session.get())).toBe(true);
    expect(statusOf(session.get())).toBe('unsaved');

    await tick();
    expect(sent[1]).toMatchObject({ document: 'Wir fotografieren Familien in Wien.', revision: 1 });
    await answer({ ok: true, revision: 2 });
    expect(session.get()).toMatchObject({ revision: 2, sending: null, trouble: null });
    expect(statusOf(session.get())).toBe('saved');
  });

  it('never starts a second save while one is on its way', async () => {
    const { session, sent, tick, waiting } = bench('');
    session.edit('a');
    await tick();
    session.edit('ab');
    session.edit('abc');
    expect(waiting()).toBe(0);
    await tick();
    expect(sent).toHaveLength(1);
  });

  it('a save holds exactly the changes it is counted for, however fast the typing', () => {
    let state = startEditing('', 0);
    state = editing(state, { type: 'edited', document: 'a' });
    state = editing(state, { type: 'sent' });
    state = editing(state, { type: 'edited', document: 'ab' });
    // A second "sent" in the same moment changes nothing: one save at a time.
    expect(editing(state, { type: 'sent' })).toBe(state);
    state = editing(state, { type: 'saved', revision: 1 });
    expect(state).toMatchObject({ document: 'ab', edits: 2, savedEdits: 1, revision: 1 });
    expect(maySend(state)).toBe(true);
  });
});

describe('saving', () => {
  it('waits until the person pauses: every keystroke moves the save back', async () => {
    const { session, sent, tick, waiting } = bench('');
    session.edit('a');
    session.edit('ab');
    session.edit('abc');
    expect(waiting()).toBe(1);
    expect(sent).toHaveLength(0);
    expect(await tick()).toBe(1500);
    expect(sent.map((save) => save.document)).toEqual(['abc']);
  });

  it('has nothing to do while nothing was typed', async () => {
    const { session, sent, waiting } = bench('Preise', 4);
    expect(statusOf(session.get())).toBe('saved');
    expect(waiting()).toBe(0);
    await session.flush();
    expect(sent).toHaveLength(0);
  });

  it('names the revision it saw, and the first save of a page names none', async () => {
    const first = bench('');
    first.session.edit('a');
    await first.tick();
    expect(first.sent[0]?.revision).toBe(0);

    const later = bench('Preise', 7);
    later.session.edit('Preise 2027');
    await later.tick();
    expect(later.sent[0]?.revision).toBe(7);
  });

  it('is tried again when it did not arrive, and what was typed stays', async () => {
    const { session, sent, tick, answer, cutConnection } = bench('');
    cutConnection(true);
    session.edit('Im Zug getippt');
    await tick();
    expect(statusOf(session.get())).toBe('unreachable');
    expect(session.get().document).toBe('Im Zug getippt');
    session.edit('Im Zug getippt, im Tunnel');

    cutConnection(false);
    expect(await tick()).toBe(5000);
    expect(sent.map((save) => save.document)).toEqual(['Im Zug getippt, im Tunnel']);
    await answer({ ok: true, revision: 1 });
    expect(statusOf(session.get())).toBe('saved');
  });

  it('stops when the server refuses, until the person asks to try again', async () => {
    const { session, sent, tick, answer, waiting } = bench('');
    session.edit('a');
    await tick();
    await answer({ ok: false, trouble: 'refused' });
    expect(statusOf(session.get())).toBe('refused');
    session.edit('ab');
    expect(waiting()).toBe(0);
    expect(session.get().document).toBe('ab');

    // Signed in again in another tab, say. What was typed in the meantime goes with it.
    session.retry();
    expect(sent.map((save) => save.document)).toEqual(['a', 'ab']);
    await answer({ ok: true, revision: 1 });
    expect(statusOf(session.get())).toBe('saved');
  });
});

describe('when somebody else saved in between', () => {
  const conflicted = async () => {
    const made = bench('Preise', 3);
    made.session.edit('Preise, meine Fassung');
    await made.tick();
    await made.answer({ ok: false, trouble: 'conflict' });
    return made;
  };

  it('saving stops and nothing is replaced, on either side', async () => {
    const { session, sent, waiting } = await conflicted();
    expect(statusOf(session.get())).toBe('conflict');
    session.edit('Preise, meine Fassung, weiter');
    expect(waiting()).toBe(0);
    expect(sent).toHaveLength(1);
    expect(session.get().document).toBe('Preise, meine Fassung, weiter');
  });

  it('keeping my side saves it on top of theirs', async () => {
    const { session, sent, tick, answer } = await conflicted();
    session.rebase(5);
    await tick();
    expect(sent[1]).toEqual(
      expect.objectContaining({ document: 'Preise, meine Fassung', revision: 5 }),
    );
    await answer({ ok: true, revision: 6 });
    expect(statusOf(session.get())).toBe('saved');
  });

  it('taking their side shows theirs, and there is nothing left to save', async () => {
    const { session, waiting } = await conflicted();
    session.adopt('Preise, ihre Fassung', 5);
    expect(session.get()).toMatchObject({ document: 'Preise, ihre Fassung', revision: 5 });
    expect(statusOf(session.get())).toBe('saved');
    expect(waiting()).toBe(0);
  });
});

describe('before a version is cut', () => {
  it('flush saves at once, and waits for typing that came in the meantime', async () => {
    const { session, sent, answer } = bench('');
    session.edit('a');
    const flushed = session.flush();
    expect(sent).toHaveLength(1);
    session.edit('ab');
    await answer({ ok: true, revision: 1 });
    // The first save came back, but more was typed: flush is not done yet.
    expect(sent.map((save) => save.document)).toEqual(['a', 'ab']);
    await answer({ ok: true, revision: 2 });
    expect(await flushed).toMatchObject({ document: 'ab', revision: 2, savedEdits: 2 });
  });

  it('flush answers when something is in the way, without waiting for ever', async () => {
    const { session, answer } = bench('');
    session.edit('a');
    const flushed = session.flush();
    await answer({ ok: false, trouble: 'conflict' });
    expect((await flushed).trouble).toBe('conflict');
  });

  it('no save leaves while a version is being cut; what is typed then is saved afterwards', async () => {
    const { session, sent, tick, answer, waiting } = bench('Preise', 2);
    session.edit('Preise 2027');
    const flushed = session.flush();
    await answer({ ok: true, revision: 3 });
    const { edits } = await flushed;

    const release = session.hold();
    session.edit('Preise 2027, Nachtrag');
    expect(waiting()).toBe(0);
    await session.flush();
    expect(sent).toHaveLength(1);

    // The version is cut; only now may the typing go, into a new working copy.
    session.cut(edits);
    release();
    release();
    expect(waiting()).toBe(1);
    await tick();
    expect(sent[1]).toEqual(
      expect.objectContaining({ document: 'Preise 2027, Nachtrag', revision: 0 }),
    );
  });

  it('a save that did not arrive is still tried again after a flush that could do nothing', async () => {
    const { session, sent, tick, cutConnection } = bench('');
    cutConnection(true);
    session.edit('a');
    await tick();
    await session.flush();
    cutConnection(false);
    expect(await tick()).toBe(5000);
    expect(sent.map((save) => save.document)).toEqual(['a']);
  });

  it('the cut takes the working copy with it, and typing since then starts a new one', async () => {
    const { session, sent, tick, answer } = bench('Preise', 2);
    session.edit('Preise 2027');
    const flushed = session.flush();
    await answer({ ok: true, revision: 3 });
    const { edits } = await flushed;

    // While the version is being cut, the person types on.
    session.edit('Preise 2027, Nachtrag');
    session.cut(edits);
    expect(session.get()).toMatchObject({ revision: 0, savedEdits: 1, edits: 2 });
    await tick();
    expect(sent[1]).toEqual(
      expect.objectContaining({ document: 'Preise 2027, Nachtrag', revision: 0 }),
    );
  });
});

describe('a session that ended', () => {
  it('starts no further save', () => {
    const { session, waiting } = bench('');
    session.edit('a');
    session.stop();
    expect(waiting()).toBe(0);
    session.edit('ab');
    expect(waiting()).toBe(0);
    expect(session.get().document).toBe('ab');
  });

  it('tells its listeners of every change until they leave', () => {
    const { session } = bench('');
    let calls = 0;
    const leave = session.subscribe(() => {
      calls += 1;
    });
    session.edit('a');
    session.edit('ab');
    leave();
    session.edit('abc');
    expect(calls).toBe(2);
  });
});
