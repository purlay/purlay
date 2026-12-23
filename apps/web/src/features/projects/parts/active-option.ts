/**
 * The active choice of a picker: a field that keeps the focus over a listbox it points into (`aria-activedescendant`). The
 * arrows walk the choices and go round at the ends, Home and End go to the first and the last, and the active one is kept in
 * sight. What a choice does, and what Enter, Tab and Escape do beside it, is the picker's own.
 *
 * Not the lists that open at a caret (a comment's people, Chat's suggestions): there Home and End belong to the words.
 */
import { useEffect, useState } from 'react';

export interface ActiveOption {
  /** Which choice is active; 0 while there is none. */
  readonly active: number;
  /** Its element's id, for the field's `aria-activedescendant`; none while there is no choice. */
  readonly activeId: string | undefined;
  readonly setActive: (at: number) => void;
  /** Takes a key of the field that walks the list, or one a composition holds; `false` leaves it to the picker. */
  readonly walk: (event: React.KeyboardEvent) => boolean;
}

export const useActiveOption = ({
  count,
  idOf,
  drawn = true,
}: {
  readonly count: number;
  /** The id of the element that draws the choice at a place. */
  readonly idOf: (at: number) => string;
  /** Whether the list is on the page now, for a picker that outlives it. */
  readonly drawn?: boolean;
}): ActiveOption => {
  const [asked, setActive] = useState(0);
  const last = count - 1;
  // The list may have grown shorter since the place was asked for.
  const active = Math.max(Math.min(asked, last), 0);
  const activeId = count === 0 ? undefined : idOf(active);
  useEffect(() => {
    if (!drawn || activeId === undefined) return;
    const option = document.getElementById(activeId);
    // jsdom draws no layout, so it may lack the call.
    if (typeof option?.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' });
  }, [drawn, activeId]);

  const placeAfter = (key: string): number | null => {
    if (key === 'ArrowDown') return active >= last ? 0 : active + 1;
    if (key === 'ArrowUp') return active <= 0 ? last : active - 1;
    if (key === 'Home') return 0;
    if (key === 'End') return last;
    return null;
  };
  const walk = (event: React.KeyboardEvent): boolean => {
    // An IME's own keys: its arrows choose among its candidates, and its Enter ends the word, not the pick.
    if (event.nativeEvent.isComposing) return true;
    const next = placeAfter(event.key);
    if (next === null) return false;
    event.preventDefault();
    // In an empty list there is no last place to go to: what is found later starts at its first.
    setActive(Math.max(next, 0));
    return true;
  };
  return { active, activeId, setActive, walk };
};
