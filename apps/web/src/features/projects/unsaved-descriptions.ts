/**
 * The texts a person has written as an item's description that the server is not known to hold (G0c UX-H1, #2490): one record per
 * person, workspace and item, which outlives the panel, so that closed and opened again while a save is out it goes on with the
 * same texts and the same save. Each text is its own entry, with a state; none is ever written over by another. One leaves only
 * when the server has it, or the person puts it back, closes its offer or saves another in its place (`description-writer.ts`).
 *
 * Held in memory for the page's life: it waits through a session that ends by itself for the same person, and is forgotten when
 * they sign out or another person signs in.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { WorkItem } from '@purlay/types';
import { isPersonLast, watchPerson } from '../../data/person-here';
import type { DescriptionText } from './description-editor';

export interface UnsavedText {
  readonly id: number;
  readonly written: DescriptionText;
  /** The item's time of change, and its description, as the text is saved against them; each own save moves them on. */
  readonly against: string;
  readonly base: string;
  /**
   * `field`: what the field holds, one at most. `offered`: it gave way to somebody else's, and a toast offers it. `asked`: Use
   * mine was pressed while the field held another; it is in the queue or on its way, and offered again if refused.
   */
  readonly state: 'field' | 'offered' | 'asked';
  /** The item with the description it gave way to, for saying whose. */
  readonly theirs: WorkItem | null;
  /** The server has it, and the field shows it until the item is read back. */
  readonly landed: boolean;
}

/** A text as it was when its save was asked for: the field may go on being written in. */
export interface Sending {
  readonly id: number;
  readonly written: DescriptionText;
  /** The offers the person saved this in place of, by the Save button: they go once it lands. */
  readonly replaces: readonly number[];
}

export interface Unsaved {
  readonly texts: readonly UnsavedText[];
  /** The one save on its way, numbered so that its answer knows its own. */
  readonly out: (Sending & { readonly turn: number }) | null;
  /** What goes after it, the latest asked for last; one a text. */
  readonly queue: readonly Sending[];
}

const NOTHING: Unsaved = { texts: [], out: null, queue: [] };

interface Entry {
  readonly unsaved: Unsaved;
  readonly stopWatching: () => void;
}

const entries = new Map<string, Entry>();
const readers = new Map<string, Set<() => void>>();
const panels = new Map<string, number>();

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

export interface UnsavedStore {
  readonly read: () => Unsaved;
  /** Changes it; nothing once this person has signed out or another has signed in. */
  readonly set: (change: Partial<Unsaved>) => void;
  readonly subscribe: (reader: () => void) => () => void;
  /** Says that a panel shows it, until the returned function is called. */
  readonly show: () => () => void;
  readonly shown: () => boolean;
}

export const unsavedDescriptionOf = (
  client: QueryClient,
  {
    userId,
    workspaceId,
    itemId,
  }: { readonly userId: string; readonly workspaceId: string; readonly itemId: string },
): UnsavedStore => {
  const key = `${userId}.${workspaceId}.${itemId}`;
  const read = (): Unsaved => entries.get(key)?.unsaved ?? NOTHING;
  return {
    read,
    set: (change): void => {
      const entry = entries.get(key);
      const unsaved = { ...read(), ...change };
      if (unsaved.texts.length === 0 && unsaved.out === null) {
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
      entries.set(key, { unsaved, stopWatching });
      tell(key);
    },
    subscribe: (reader): (() => void) => {
      const reading = readers.get(key) ?? new Set<() => void>();
      readers.set(key, reading);
      reading.add(reader);
      return (): void => {
        reading.delete(reader);
        if (reading.size === 0 && readers.get(key) === reading) readers.delete(key);
      };
    },
    show: (): (() => void) => {
      panels.set(key, (panels.get(key) ?? 0) + 1);
      return (): void => {
        const left = (panels.get(key) ?? 1) - 1;
        if (left === 0) panels.delete(key);
        else panels.set(key, left);
      };
    },
    shown: () => panels.has(key),
  };
};
