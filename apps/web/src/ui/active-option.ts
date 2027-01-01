/**
 * The active choice of a picker: a field that keeps the focus over a listbox it points into (`aria-activedescendant`). The
 * arrows walk the choices and go round at the ends, Home and End go to the first and the last, and the active one is kept in
 * sight. What a choice does, and what Enter, Tab and Escape do beside it, is the picker's own.
 *
 * **`aria-selected` says what the item holds**, in every picker, never which choice is active: `aria-activedescendant` names
 * that one. A find, which holds nothing, marks none (#2480). The pointer makes a choice active only when it has moved itself
 * (`pointerMoved`).
 *
 * Here, not with one module’s pickers: Chat’s New message walks the same way.
 *
 * Not the lists that open at a caret (a comment's people, Chat's suggestions): there Home and End belong to the words.
 */
import { useCallback, useEffect, useState } from 'react';
import { duringComposition, useCompositionOfMounted } from './ime-composition';

const modified = (event: React.KeyboardEvent): boolean =>
  event.shiftKey || event.ctrlKey || event.altKey || event.metaKey;

export interface ActiveOption {
  /**
   * Which choice is active; 0 while the list is empty, and -1 where the active one left a list that still holds others, until
   * a key or the pointer chooses again.
   */
  readonly active: number;
  /** Its element's id, for the field's `aria-activedescendant`; none while there is no choice. */
  readonly activeId: string | undefined;
  readonly setActive: (at: number) => void;
  /** The field's ref: how a composition in it is known to `walk` (D-188). */
  readonly watchField: (element: HTMLInputElement | null) => (() => void) | undefined;
  /** Takes a key of the field that walks the list, or one a composition holds; `false` leaves it to the picker. */
  readonly walk: (event: React.KeyboardEvent) => boolean;
}

export const useActiveOption = ({
  count,
  idOf,
  keyOf,
  search = '',
  drawn = true,
}: {
  readonly count: number;
  /** The id of the element that draws the choice at a place. */
  readonly idOf: (at: number) => string;
  /** What the choice at a place is, whatever place it takes: the active one stays the same as the list changes. */
  readonly keyOf: (at: number) => string;
  /**
   * Which search of the server the list answers, for a picker that asks one: another one's answer starts at its first,
   * whether it was held already or comes late.
   */
  readonly search?: string;
  /** Whether the list is on the page now, for a picker that outlives it. */
  readonly drawn?: boolean;
}): ActiveOption => {
  const { composing, watch: watchField } = useCompositionOfMounted();
  // A new object at each ask: the same place asked for again (the first, at every letter typed) is scrolled back to, wherever
  // the wheel has taken the list. `key` is the choice found at that place, once a list draws one there.
  const [asked, setAsked] = useState<{
    readonly at: number;
    readonly key: string | null;
    readonly search: string;
  }>({ at: 0, key: null, search });
  const setActive = useCallback((at: number): void => {
    setAsked((before) => ({ ...before, at, key: null }));
  }, []);
  const last = count - 1;
  const searched = asked.search !== search;
  // The list may have grown shorter since the place was asked for.
  const clamped = searched ? 0 : Math.max(Math.min(asked.at, last), 0);
  const key = searched ? null : asked.key;
  const active =
    key === null || count === 0
      ? clamped
      : Array.from({ length: count }, (_, at) => keyOf(at)).indexOf(key);
  // A list emptied (a search between two answers) lets go of its choice; the next one starts at its first.
  if (key === null && count > 0) setAsked({ at: clamped, key: keyOf(clamped), search });
  else if (searched || (key !== null && count === 0)) setAsked({ at: 0, key: null, search });
  const activeId = count === 0 || active < 0 ? undefined : idOf(active);
  useEffect(() => {
    if (!drawn || activeId === undefined) return;
    const option = document.getElementById(activeId);
    // jsdom draws no layout, so it may lack the call.
    if (typeof option?.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' });
  }, [drawn, activeId, asked]);

  const placeAfter = (key: string): number | null => {
    if (key === 'ArrowDown') return active >= last ? 0 : active + 1;
    if (key === 'ArrowUp') return active <= 0 ? last : active - 1;
    if (key === 'Home') return 0;
    if (key === 'End') return last;
    return null;
  };
  const walk = (event: React.KeyboardEvent): boolean => {
    // An IME's own keys: its arrows choose among its candidates, and its Enter ends the word, not the pick.
    if (duringComposition(event, composing)) return true;
    // Held with a modifier, Home and End select or move in the words typed.
    if ((event.key === 'Home' || event.key === 'End') && modified(event)) return false;
    const next = placeAfter(event.key);
    if (next === null) return false;
    event.preventDefault();
    // In an empty list there is no last place to go to: what is found later starts at its first.
    setActive(Math.max(next, 0));
    return true;
  };
  return { active, activeId, setActive, watchField, walk };
};
