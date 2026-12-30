/**
 * What the person has selected on the page, kept: a browser lets go of it once a field takes the focus, so what opens over the
 * page (the palette) reads it before that. The words are the selection's own, with their lines, which a range's are not.
 */
import { createContext } from 'react';

export interface Selected {
  readonly words: string;
  readonly ranges: readonly Range[];
}

/** What was selected on the page as the palette opened, for what a module offers in it. */
export const SelectedAtOpening = createContext<Selected | null>(null);

/** Null when nothing is selected. */
export const readSelection = (): Selected | null => {
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed) return null;
  return {
    words: selection.toString(),
    ranges: Array.from({ length: selection.rangeCount }, (_, at) =>
      selection.getRangeAt(at).cloneRange(),
    ),
  };
};
