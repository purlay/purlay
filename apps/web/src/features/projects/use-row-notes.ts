/** What is said beside the items' rows and cards (`Note`): why a change was refused, or that somebody changed the item meanwhile. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from './views/project-views';

/** How long a note stays beside a row: long enough to read twice, not so long that it is stale. */
const NOTE_MS = 10_000;

export interface RowNotes {
  readonly notes: ReadonlyMap<string, Note>;
  /** Says a note beside an item, in place of the one it had; `offline` where it says a change was lost to the connection. */
  readonly put: (itemId: string, note: Note, offline?: boolean) => void;
  readonly clear: (itemId: string) => void;
  /**
   * Keeps the notes of these items past their time, in place of those kept before, whose notes go: what the bar for chosen items
   * says it could not change says why beside each for as long as it does.
   */
  readonly keep: (itemIds: ReadonlySet<string>) => void;
}

export const useRowNotes = ({
  onList,
  say,
}: {
  /** Whether the List is the view shown, which keeps a note until it is answered (D-458). */
  readonly onList: boolean;
  readonly say: (words: string) => void;
}): RowNotes => {
  const [notes, setNotes] = useState<ReadonlyMap<string, Note>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The notes that say a change was lost to the connection: when it comes back they are no longer true, and go (G0a B6).
  const offlineNotes = useRef(new Set<string>());
  // The notes the List keeps until answered, which go when another view is chosen.
  const listNotes = useRef(new Set<string>());
  const listShown = useRef(false);
  // The notes that go by themselves, and the items whose notes do not go meanwhile.
  const passing = useRef(new Set<string>());
  const kept = useRef<ReadonlySet<string>>(new Set());

  /** Forgets what an item's last note was waiting for. */
  const forget = useCallback((itemId: string): void => {
    offlineNotes.current.delete(itemId);
    listNotes.current.delete(itemId);
    passing.current.delete(itemId);
    const held = timers.current.get(itemId);
    if (held !== undefined) clearTimeout(held);
  }, []);

  const clear = useCallback(
    (itemId: string): void => {
      forget(itemId);
      setNotes((was) => {
        // Every change clears its item's note first; with none to clear the map stays the same object, so the List's rows
        // are not drawn again from scratch for a status change (D-369).
        if (!was.has(itemId)) return was;
        const next = new Map(was);
        next.delete(itemId);
        return next;
      });
    },
    [forget],
  );

  const put = useCallback(
    (itemId: string, note: Note, offline = false): void => {
      forget(itemId);
      setNotes((was) => new Map(was).set(itemId, note));
      if (offline) offlineNotes.current.add(itemId);
      // A refusal is said by its error toast, which the List and the Board raise from this note: said here too, it was heard twice.
      if (!note.refused && note.said !== true)
        say(note.more === undefined ? note.words : `${note.words} ${note.more}`);
      // A refused finish over a blocker, and a conflict that waits on the person's Use mine, stay until dismissed or the row
      // changes again (G2 design §3.1, spec §7.4).
      if (note.blocked !== undefined || note.conflict !== undefined) return;
      // On the List, another person's change said meanwhile is a line under its row (D-458): it stays until its OK or the
      // row's next change, so the rows under it never move by themselves. Elsewhere it is a few words beside the item, which go.
      if (!note.refused && listShown.current) {
        listNotes.current.add(itemId);
        return;
      }
      passing.current.add(itemId);
      if (kept.current.has(itemId)) return;
      timers.current.set(
        itemId,
        setTimeout(() => {
          clear(itemId);
        }, NOTE_MS),
      );
    },
    [forget, clear, say],
  );

  const keep = useCallback(
    (itemIds: ReadonlySet<string>): void => {
      const before = kept.current;
      kept.current = itemIds;
      for (const itemId of [...passing.current])
        if (itemIds.has(itemId)) clearTimeout(timers.current.get(itemId));
        else if (before.has(itemId)) clear(itemId);
    },
    [clear],
  );

  useEffect(() => {
    const held = timers.current;
    return (): void => {
      for (const timer of held.values()) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const back = (): void => {
      for (const itemId of [...offlineNotes.current]) clear(itemId);
    };
    window.addEventListener('online', back);
    return (): void => {
      window.removeEventListener('online', back);
    };
  }, [clear]);

  useEffect(() => {
    listShown.current = onList;
    if (onList) return;
    // Another view chosen: what the List kept on its lines has been read there, and is not carried beside a card.
    for (const itemId of [...listNotes.current]) clear(itemId);
  }, [onList, clear]);

  return { notes, put, clear, keep };
};
