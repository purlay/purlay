/**
 * A comment begun on a work item and not sent, kept until it is sent, through Escape, Close, another item and a reload (r2 M2,
 * F4). One entry per person and item in the browser's storage, as a chat draft is kept per person and conversation, so
 * whoever signs in next on this browser never finds another's words, and signing out forgets them with every other personal
 * key (`purlay.comment.` in `browser-storage.ts`). The words and the people picked for them are kept together, so a reloaded
 * `@name` is still sent as that person's mention.
 *
 * Storage can be missing, full or refuse; none of that throws through the composer. Then the words are kept for the page's
 * life only, as they were before a reload could keep them.
 */
import { PERSON_KEY, noteStorageFailure, type ClientStorage } from '../../data/browser-storage';
import { ofThePerson } from '../../lib/page-person';

/** A person picked after `@`: who, and the name the text shows for them. */
export interface PickedPerson {
  readonly id: string;
  readonly name: string;
}

export interface CommentDraft {
  readonly text: string;
  readonly picked: readonly PickedPerson[];
}

type DraftStorage = Pick<ClientStorage, 'getItem' | 'setItem' | 'removeItem'>;

/** Where the comment one person is writing on one item is kept. */
const draftKey = (userId: string, itemId: string): string => `purlay.comment.${userId}.${itemId}`;

/** The page's own copy, for a browser whose storage is missing or refused the last write. */
const unsaved = ofThePerson(new Map<string, CommentDraft>());

/** Test seam: forget the page's own copies, as a reload does. */
export const forgetUnsavedCommentDrafts = (): void => {
  unsaved.clear();
};

const isPicked = (value: unknown): value is PickedPerson =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Record<string, unknown>)['id'] === 'string' &&
  typeof (value as Record<string, unknown>)['name'] === 'string';

/** What storage holds, if it is a draft: anything else (another version, a hand edit) is no draft. */
const draftOf = (stored: string): CommentDraft | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const { text, picked } = parsed as Record<string, unknown>;
  if (typeof text !== 'string' || text === '' || !Array.isArray(picked)) return undefined;
  return picked.every(isPicked) ? { text, picked } : undefined;
};

export const readCommentDraft = (
  storage: DraftStorage | null,
  userId: string,
  itemId: string,
): CommentDraft | undefined => {
  const key = draftKey(userId, itemId);
  if (storage !== null) {
    try {
      const stored = storage.getItem(key);
      if (stored !== null) return draftOf(stored);
    } catch {
      noteStorageFailure('comment-draft-read');
    }
  }
  return unsaved.get(key);
};

/**
 * Keeps the draft, or forgets it when it is `null` (sent, or emptied). Nothing is kept once the page is no longer this
 * person's (signed out, or someone else signed in in another tab): that would put the words back for whoever is next (#694).
 */
export const writeCommentDraft = (
  storage: DraftStorage | null,
  userId: string,
  itemId: string,
  draft: CommentDraft | null,
): void => {
  const key = draftKey(userId, itemId);
  if (storage === null) {
    if (draft === null) unsaved.delete(key);
    else unsaved.set(key, draft);
    return;
  }
  unsaved.delete(key);
  try {
    if (storage.getItem(PERSON_KEY) !== userId) return;
    if (draft === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(draft));
  } catch {
    // Not remembered past a reload; kept for the page's life instead, and noted once.
    noteStorageFailure('comment-draft-write');
    if (draft !== null) unsaved.set(key, draft);
  }
};
