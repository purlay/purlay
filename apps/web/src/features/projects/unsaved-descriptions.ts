/**
 * The descriptions a person wrote that the server does not hold yet (G0c UX-H1): the panel opens with the text again rather than
 * the stored one. A text is kept from the moment it is sent, so a panel closed and opened again while its save is out shows it
 * too, until it lands, is put back to what was stored, or is written further (#2490). One entry per person, workspace and item,
 * held in memory for the page's life: it waits through a session that ends by itself for the same person, and is forgotten when
 * they sign out or another person signs in.
 */
import type { QueryClient } from '@tanstack/react-query';
import { isPersonLast, watchPerson } from '../../data/person-here';
import type { DescriptionText } from './description-editor';

interface UnsavedDescription {
  readonly written: DescriptionText;
  /** The item's time of change, and its description, as the text was written against them. */
  readonly against: string;
  readonly base: string;
}

interface Entry {
  readonly description: UnsavedDescription;
  readonly stopWaiting: () => void;
}

const unsaved = new Map<string, Entry>();

/** One description is another when both its words and its format are: a list made a paragraph is a change to save. */
export const sameDescription = (one: DescriptionText, other: DescriptionText): boolean =>
  one.text === other.text && one.format === other.format;

/** Test seam: forget every kept text, as a reload does. */
export const forgetUnsavedDescriptions = (): void => {
  for (const { stopWaiting } of unsaved.values()) stopWaiting();
  unsaved.clear();
};

/** What one person has written for one item and the server does not hold. */
export const unsavedDescriptionOf = (
  client: QueryClient,
  {
    userId,
    workspaceId,
    itemId,
  }: { readonly userId: string; readonly workspaceId: string; readonly itemId: string },
): {
  readonly read: () => UnsavedDescription | undefined;
  /** Keeps the text; nothing once this person has signed out or another has signed in. */
  readonly keep: (description: UnsavedDescription) => void;
  readonly forget: () => void;
  /** Whether `written` is still what is kept: a save answered late says nothing of a text that took its place. */
  readonly holds: (written: DescriptionText) => boolean;
} => {
  const key = `${userId}.${workspaceId}.${itemId}`;
  const read = (): UnsavedDescription | undefined => unsaved.get(key)?.description;
  const forget = (): void => {
    unsaved.get(key)?.stopWaiting();
    unsaved.delete(key);
  };
  return {
    read,
    forget,
    keep: (description): void => {
      // What is kept already is still this person's: it goes as they do.
      if (!unsaved.has(key) && !isPersonLast(client, userId)) return;
      forget();
      unsaved.set(key, { description, stopWaiting: watchPerson(client, userId, { gone: forget }) });
    },
    holds: (written): boolean => {
      const kept = read();
      return kept !== undefined && sameDescription(kept.written, written);
    },
  };
};
