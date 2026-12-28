/**
 * What was typed for a decision that was sent and not taken (#2270): it outlives the decision bar, so a refused one is there
 * to send again, and says which decision it was written over. Kept in the browser's storage, as a comment's draft is, so it
 * waits for the same person through a sign-in that loads the page again; a sign-out, or somebody else signing in here,
 * forgets it with every other personal key (`purlay.decision.` in `browser-storage.ts`, #2367).
 */
import { REVISIT_INS, type RevisitIn } from '@purlay/types';
import { PERSON_KEY, noteStorageFailure, type ClientStorage } from '../../../data/browser-storage';
import { ofThePerson } from '../../../lib/page-person';

export interface DecisionDraft {
  readonly reason: string;
  readonly revisitIn: RevisitIn;
  /** The decision it was written over, as a request names it: `null` for an idea that had none. */
  readonly basedOn: string | null;
}

/** The page's own copy, for a browser whose storage is missing or refused the last write. */
const unsaved = ofThePerson(new Map<string, DecisionDraft>());

/** What storage holds, if it is a draft: anything else (another version, a hand edit) is no draft. */
const draftOf = (stored: string): DecisionDraft | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const { reason, revisitIn, basedOn } = parsed as Record<string, unknown>;
  const kept = REVISIT_INS.find((each) => each === revisitIn);
  if (typeof reason !== 'string' || kept === undefined) return undefined;
  if (basedOn !== null && typeof basedOn !== 'string') return undefined;
  return { reason, revisitIn: kept, basedOn };
};

export const decisionDraftsOf = (
  storage: ClientStorage | null,
  userId: string,
  ideaId: string,
): {
  readonly read: () => DecisionDraft | undefined;
  readonly keep: (draft: DecisionDraft) => void;
  readonly drop: () => void;
} => {
  const key = `purlay.decision.${userId}.${ideaId}`;
  const forget = (): void => {
    try {
      storage?.removeItem(key);
    } catch {
      noteStorageFailure('decision-draft-write');
    }
  };
  return {
    read: (): DecisionDraft | undefined => {
      // A copy of the page's own is there only where the record could not be written, so it is the newer one.
      const held = unsaved.get(key);
      if (held !== undefined) return held;
      try {
        const stored = storage?.getItem(key);
        if (stored !== undefined && stored !== null) return draftOf(stored);
      } catch {
        noteStorageFailure('decision-draft-read');
      }
      return undefined;
    },
    keep: (draft): void => {
      unsaved.delete(key);
      if (storage === null) {
        unsaved.set(key, draft);
        return;
      }
      try {
        // No longer this person's page (signed out, or somebody else signed in in another tab): nothing is put back (#694).
        if (storage.getItem(PERSON_KEY) === userId) storage.setItem(key, JSON.stringify(draft));
      } catch {
        noteStorageFailure('decision-draft-write');
        unsaved.set(key, draft);
        // The older record would come back after a reload, in place of what was written since.
        forget();
      }
    },
    drop: (): void => {
      unsaved.delete(key);
      forget();
    },
  };
};
