/**
 * The descriptions a person wrote that the server does not hold yet, by item (G0c UX-H1): the panel opens with the text again
 * rather than the stored one. A text is kept from the moment it is sent, so a panel closed and opened again while its save is
 * out shows it too, until it lands, is put back to what was stored, or is written further (#2490). Held for the page's life only.
 */
import type { DescriptionText } from './description-editor';

interface UnsavedDescription {
  readonly written: DescriptionText;
  /** The item's time of change, and its description, as the text was written against them. */
  readonly against: string;
  readonly base: string;
}

const unsaved = new Map<string, UnsavedDescription>();

/** One description is another when both its words and its format are: a list made a paragraph is a change to save. */
export const sameDescription = (one: DescriptionText, other: DescriptionText): boolean =>
  one.text === other.text && one.format === other.format;

export const unsavedDescriptionOf = (itemId: string): UnsavedDescription | undefined =>
  unsaved.get(itemId);

export const keepUnsavedDescription = (itemId: string, description: UnsavedDescription): void => {
  unsaved.set(itemId, description);
};

export const forgetUnsavedDescription = (itemId: string): void => {
  unsaved.delete(itemId);
};

/** Test seam: forget every kept text, as a reload does. */
export const forgetUnsavedDescriptions = (): void => {
  unsaved.clear();
};

/** Whether `written` is still what is kept for the item: a save answered late says nothing of a text that took its place. */
export const isUnsavedDescription = (itemId: string, written: DescriptionText): boolean => {
  const kept = unsaved.get(itemId);
  return kept !== undefined && sameDescription(kept.written, written);
};
