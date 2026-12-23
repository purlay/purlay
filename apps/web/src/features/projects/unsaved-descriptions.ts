/**
 * What a person is writing as an item's description, and its save (G0c UX-H1, #2490). It is one per person, workspace and item,
 * and outlives the panel: closed and opened again while a save is out, the panel goes on with the same text and the same save.
 * It is there from the first change until the item holds the text, or the text is put back to what is stored or gives way to
 * somebody else's. Held in memory for the page's life: it waits through a session that ends by itself for the same person, and
 * is forgotten when they sign out or another person signs in.
 */
import type { QueryClient } from '@tanstack/react-query';
import { isPersonLast, watchPerson } from '../../data/person-here';
import type { DescriptionText } from './description-editor';

interface DescriptionWriting {
  /** What the person has written, until the item holds it; `null` while the description is as stored. */
  readonly draft: DescriptionText | null;
  /** The item's time of change, and its description, as the text is written against them; each own save moves them on. */
  readonly against: string;
  readonly base: string;
  /** A save is on its way. */
  readonly saving: boolean;
  /** The latest text asked for while one is, sent when it has its answer. */
  readonly held: DescriptionText | null;
  /** The text last sent. */
  readonly sent: DescriptionText | null;
  /** The text last sent landed. */
  readonly landed: boolean;
}

const NOTHING: DescriptionWriting = {
  draft: null,
  against: '',
  base: '',
  saving: false,
  held: null,
  sent: null,
  landed: false,
};

interface Entry {
  readonly writing: DescriptionWriting;
  readonly stopWatching: () => void;
}

const entries = new Map<string, Entry>();
const readers = new Map<string, Set<() => void>>();

const tell = (key: string): void => {
  for (const reader of [...(readers.get(key) ?? [])]) reader();
};

const forget = (key: string): void => {
  entries.get(key)?.stopWatching();
  entries.delete(key);
  tell(key);
};

/** One description is another when both its words and its format are: a list made a paragraph is a change to save. */
export const sameDescription = (one: DescriptionText, other: DescriptionText): boolean =>
  one.text === other.text && one.format === other.format;

/** Test seam: forget everything being written, as a reload does. */
export const forgetUnsavedDescriptions = (): void => {
  for (const key of [...entries.keys()]) forget(key);
};

export interface WritingStore {
  readonly read: () => DescriptionWriting;
  /** Changes it; nothing once this person has signed out or another has signed in. */
  readonly set: (change: Partial<DescriptionWriting>) => void;
  readonly subscribe: (reader: () => void) => () => void;
  /** Whether a panel shows it now. */
  readonly shown: () => boolean;
}

export const descriptionWritingOf = (
  client: QueryClient,
  {
    userId,
    workspaceId,
    itemId,
  }: { readonly userId: string; readonly workspaceId: string; readonly itemId: string },
): WritingStore => {
  const key = `${userId}.${workspaceId}.${itemId}`;
  const read = (): DescriptionWriting => entries.get(key)?.writing ?? NOTHING;
  return {
    read,
    set: (change): void => {
      const entry = entries.get(key);
      const writing = { ...read(), ...change };
      if (writing.draft === null && !writing.saving) {
        forget(key);
        return;
      }
      if (entry === undefined && !isPersonLast(client, userId)) return;
      const stopWatching =
        entry?.stopWatching ??
        watchPerson(client, userId, {
          gone: () => {
            forget(key);
          },
        });
      entries.set(key, { writing, stopWatching });
      tell(key);
    },
    subscribe: (reader): (() => void) => {
      const reading = readers.get(key) ?? new Set<() => void>();
      readers.set(key, reading);
      reading.add(reader);
      return (): void => {
        reading.delete(reader);
        if (reading.size === 0) readers.delete(key);
      };
    },
    shown: () => readers.has(key),
  };
};
