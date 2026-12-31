/**
 * The filter card's draft kept beside the view's filter (D-542): each change is drawn and applied at once, and a filter changed by
 * anything else while the card is open (Back, another view, Reset) is drawn anew.
 */
import { useState } from 'react';
import type { ItemFilter } from '@purlay/types';
import { draftOf, filterOf, withClauseAt, type ClauseKey, type FilterDraft } from './filter-draft';
import { filterAddress } from './more-filters';

/** What the conditions say, whatever order they are said in; the finished hidden and Blocked only are no conditions. */
const saidBy = (filter: ItemFilter): string =>
  JSON.stringify(filterAddress({ ...filter, hideFinished: false, blocked: false }));

interface Held {
  readonly draft: FilterDraft;
  /** The filter last drawn from. */
  readonly seen: string;
  /** What was applied here and is still to come back as the view's filter, oldest first. */
  readonly sent: readonly string[];
}

export const useFilterDraft = (
  filter: ItemFilter,
  onFilter: (filter: ItemFilter) => void,
  on: ClauseKey | null,
): {
  readonly draft: FilterDraft;
  /** The condition the card was asked to open on. */
  readonly asked: number | null;
  /** Draws the draft and applies it, beside what holds whatever the groups say (`standing`, the view's own unless given). */
  readonly change: (next: FilterDraft, standing?: ItemFilter) => void;
} => {
  const [first] = useState(() => {
    const draft = draftOf(filter);
    return on === null ? { draft, condition: null } : withClauseAt(draft, on);
  });
  const said = saidBy(filter);
  const [held, setHeld] = useState<Held>({ draft: first.draft, seen: said, sent: [] });
  let now = held;
  if (said !== held.seen) {
    const at = held.sent.indexOf(said);
    now =
      at === -1
        ? { draft: draftOf(filter), seen: said, sent: [] }
        : { ...held, seen: said, sent: held.sent.slice(at + 1) };
    setHeld(now);
  }
  const change = (draft: FilterDraft, standing = filter): void => {
    const next = filterOf(draft, standing);
    const says = saidBy(next);
    // A condition that asks nothing yet, or one taken away before it did, leaves the view as it is.
    const same = says === (now.sent.at(-1) ?? now.seen);
    setHeld({ ...now, draft, ...(same ? {} : { sent: [...now.sent, says] }) });
    if (!same || standing !== filter) onFilter(next);
  };
  return { draft: now.draft, asked: first.condition, change };
};
