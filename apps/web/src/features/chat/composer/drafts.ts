/**
 * Unsent text survives a channel switch, a reload and a closed tab.
 *
 * "Losing a half-written message on a channel switch is unforgivable in a tool people
 * live in" (`UX.md` §5). One entry per place a person can write — a channel, or one
 * thread in it — in `localStorage`, per device and with no schema, like the theme and
 * the language (D-41). Storage can be missing (a private window), full or refuse; none
 * of that is allowed to throw through the composer. Accesses are guarded; failures are
 * reported with retry while the text remains editable and sendable.
 *
 * Several tabs may show one place. A tab writes only words its person changed there, and removes only the words it knows, so
 * the newest stay and none is emptied by a tab that never had them (#3089).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { isClaimedBy, noteStorageFailure, removeKnown } from '../../../data/browser-storage';
import type { Schedule } from '../../../lib/schedule';
import type { KeyValueStorage } from '../../../theme/theme';

export interface DraftStorage extends KeyValueStorage {
  removeItem(key: string): void;
  /** How many entries there are, and the name of each: what lists a person's drafts (D-215). */
  readonly length: number;
  key(index: number): string | null;
}

/**
 * The entry for one person in one place to write. A channel and a thread in it never share one,
 * and nor do two people: whoever signs in next on this browser cannot read a draft that is not
 * theirs, whatever order a sign-out and the composer's last write happen in (#694).
 */
export const draftKey = (
  userId: string,
  channelId: string,
  parentId: string | undefined,
): string =>
  parentId === undefined
    ? `purlay.draft.${userId}.${channelId}`
    : `purlay.draft.${userId}.${channelId}.${parentId}`;

export const readDraft = (storage: DraftStorage | null, key: string): string => {
  try {
    return storage?.getItem(key) ?? '';
  } catch {
    noteStorageFailure('draft-read');
    return '';
  }
};

/**
 * Keeps the words of a place over the `known` ones, those last read or written there by who asks. No words removes the entry (a
 * person who sent what they wrote leaves nothing behind), unless another tab has written others since. Answers whether it could.
 */
export const writeDraft = (
  storage: DraftStorage | null,
  key: string,
  text: string,
  known: string,
): boolean => {
  if (storage === null) return text === '';
  try {
    if (text === '') removeKnown(storage, key, known);
    else storage.setItem(key, text);
    return true;
  } catch {
    // Not remembered; the composer carries on.
    noteStorageFailure('draft-write');
    return false;
  }
};

/** A draft found in storage: where it was being written, and what. */
export interface Draft {
  readonly key: string;
  readonly channelId: string;
  /** The thread's root, for a reply being written; null for the channel. */
  readonly parentId: string | null;
  readonly text: string;
}

/**
 * Every draft of this person on this device (D-215): read from the entries' names, so nothing is kept
 * apart from the drafts themselves. Another person's on the same browser are not theirs to list (#694).
 * A storage that refuses is no drafts, said once, never an error on the screen.
 */
export const listDrafts = (storage: DraftStorage | null, userId: string): readonly Draft[] => {
  if (storage === null) return [];
  const prefix = `purlay.draft.${userId}.`;
  const found: Draft[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix) !== true) continue;
      const [channelId, parentId, extra] = key.slice(prefix.length).split('.');
      if (channelId === undefined || channelId === '' || extra !== undefined) continue;
      const text = storage.getItem(key) ?? '';
      if (text.trim() === '') continue;
      found.push({ key, channelId, parentId: parentId ?? null, text });
    }
  } catch {
    noteStorageFailure('draft-read');
    return [];
  }
  return found;
};

/** How long after the last keystroke the draft is written: often enough to lose nothing, rarely enough to cost nothing. */
export const DRAFT_DEBOUNCE_MS = 300;

/**
 * Keeps the draft of one place written while its text changes: a moment after typing stops, and for
 * certain as the composer goes. `latest` is the text at that moment, which a cleanup cannot read from a render. The first
 * `text` is the draft as it was read: until it is changed here, nothing is written.
 */
export const useDraftWriter = (
  place: {
    readonly storage: DraftStorage | null;
    readonly schedule: Schedule;
    readonly userId: string;
    readonly key: string;
    readonly isCurrent: () => boolean;
  },
  text: string,
  latest: RefObject<string>,
): {
  readonly failed: boolean;
  readonly retry: () => void;
  /** Writes now what `latest` holds: once a message is sent, a reload must not bring it back. */
  readonly save: () => void;
} => {
  const { storage, schedule, userId, key, isCurrent } = place;
  const [failed, setFailed] = useState(false);
  // What storage holds of this place as far as this tab knows.
  const known = useRef(text);
  const flush = useCallback(
    (notify: boolean): void => {
      // A closing page must obey exactly the same account/ownership boundary as a timer.
      if (!isCurrent()) return;
      if (storage !== null && !isClaimedBy(storage, userId)) {
        if (notify) setFailed(latest.current !== '');
        return;
      }
      const words = latest.current;
      const saved = words === known.current || writeDraft(storage, key, words, known.current);
      if (saved) known.current = words;
      if (notify) setFailed(!saved);
    },
    [storage, userId, key, isCurrent, latest],
  );
  // Debounced: written a moment after typing stops — while the page is still this person's.
  useEffect(() => {
    const cancel = schedule(() => {
      flush(true);
    }, DRAFT_DEBOUNCE_MS);
    return cancel;
  }, [text, schedule, flush]);

  // Written for certain as the composer goes — a channel switch or a closed screen —
  // so the last keystrokes are never inside a timer that never fires. Not after a sign-out, or
  // after somebody else signed in in another tab: that would put the words back for them (#694).
  useEffect(() => {
    const hide = (): void => {
      flush(false);
    };
    const visibility = (): void => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', visibility);
    return (): void => {
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', visibility);
      flush(false);
    };
  }, [flush]);
  return {
    failed,
    retry: (): void => {
      flush(true);
    },
    save: (): void => {
      flush(false);
    },
  };
};
