/**
 * What a person has begun to write and not sent, kept by person and by what it is about (#2483): the one place a form keeps it.
 *
 * - **On the page** (`begunOnPage`): for the page's life, never stored. What a form uses unless something below says otherwise.
 * - **In the browser** (`begunInBrowser`): through a reload too, for the two that always were: a comment, and a decision sent
 *   and not taken. Where storage is missing or refuses, the page's own copy stands in.
 *
 * **Several tabs share the browser's.** The newest words stay, and a tab lets go only of a record as it knows it, never of one
 * another tab wrote since (#3089).
 *
 * Both are forgotten when the person leaves the page or another signs in (`page-person.ts`, `browser-storage.ts`), and not by a
 * session that only ended. **Nothing secret is ever given to either**: a form names each field it keeps (`use-begun-form.ts`).
 */
import { ofThePerson } from '../lib/page-person';
import { PERSON_KEY, noteStorageFailure, removeKnown, type ClientStorage } from './browser-storage';

export interface BegunWords<Kept> {
  /** `about`: what is being written on, by its id; what has none (something new) goes by the workspace it is made in. */
  readonly read: (userId: string, about: string) => Kept | undefined;
  readonly keep: (userId: string, about: string, kept: Kept) => void;
  readonly drop: (userId: string, about: string) => void;
}

export const begunOnPage = <Kept>(): BegunWords<Kept> => {
  const held = ofThePerson(new Map<string, Kept>());
  const keyOf = (userId: string, about: string): string => `${userId}.${about}`;
  return {
    read: (userId, about) => held.get(keyOf(userId, about)),
    keep: (userId, about, kept): void => {
      held.set(keyOf(userId, about), kept);
    },
    drop: (userId, about): void => {
      held.delete(keyOf(userId, about));
    },
  };
};

/** What storage holds under a key, as an object to look into: anything else (another version, a hand edit) is nothing kept. */
const objectIn = (stored: string): Readonly<Record<string, unknown>> | undefined => {
  try {
    const parsed: unknown = JSON.parse(stored);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  } catch {
    return undefined;
  }
};

export const begunInBrowser = <Kept>({
  prefix,
  name,
  readAs,
}: {
  /** One of `PERSONAL_PREFIXES` (`browser-storage.ts`), so a sign-out forgets it. */
  readonly prefix: string;
  /** What a storage that fails is noted as. */
  readonly name: string;
  /** The stored object, if it is what this keeps. */
  readonly readAs: (stored: Readonly<Record<string, unknown>>) => Kept | undefined;
}): ((storage: ClientStorage | null) => BegunWords<Kept>) => {
  const unsaved = begunOnPage<Kept>();
  /** Each record as this tab last read or wrote it, by its key. */
  const known = ofThePerson(new Map<string, string>());
  return (storage) => {
    const keyOf = (userId: string, about: string): string => `${prefix}${userId}.${about}`;
    const forget = (userId: string, about: string): void => {
      const key = keyOf(userId, about);
      try {
        if (storage !== null) removeKnown(storage, key, known.get(key));
      } catch {
        noteStorageFailure(`${name}-write`);
      }
    };
    return {
      read: (userId, about): Kept | undefined => {
        // A copy of the page's own is there only where the record could not be written, so it is the newer one.
        const held = unsaved.read(userId, about);
        if (held !== undefined) return held;
        try {
          const key = keyOf(userId, about);
          const record = storage?.getItem(key) ?? null;
          if (record === null) return undefined;
          known.set(key, record);
          const stored = objectIn(record);
          return stored === undefined ? undefined : readAs(stored);
        } catch {
          noteStorageFailure(`${name}-read`);
          return undefined;
        }
      },
      keep: (userId, about, kept): void => {
        unsaved.drop(userId, about);
        if (storage === null) {
          unsaved.keep(userId, about, kept);
          return;
        }
        try {
          // No longer this person's page (signed out, or somebody else signed in in another tab): nothing is put back (#694).
          if (storage.getItem(PERSON_KEY) !== userId) return;
          const [key, record] = [keyOf(userId, about), JSON.stringify(kept)];
          storage.setItem(key, record);
          known.set(key, record);
        } catch {
          noteStorageFailure(`${name}-write`);
          unsaved.keep(userId, about, kept);
          // This tab's older record would come back after a reload, in place of what was written since.
          forget(userId, about);
        }
      },
      drop: (userId, about): void => {
        unsaved.drop(userId, about);
        forget(userId, about);
      },
    };
  };
};
