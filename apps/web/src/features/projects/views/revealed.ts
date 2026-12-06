/**
 * What a search or a filter finds is shown wherever it is (the stand-up's finding, 2026-12-02): while the List is narrowed, every
 * item with something found under it is open, a stage folded before the search included, so a match is never hidden inside a
 * branch that says nothing of it. The person's own open and closed branches are kept as they were and come back when the search
 * is cleared; a branch closed while searching stays closed until then.
 */
import { useCallback, useMemo, useState } from 'react';
import type { ItemTree } from '@purlay/types';

/** The branches shown open while narrowed: the person's, and every one holding what was found, but those closed meanwhile. */
export const revealed = (
  expanded: ReadonlySet<string>,
  tree: ItemTree,
  folded: ReadonlySet<string>,
): ReadonlySet<string> => {
  const open = new Set(expanded);
  for (const id of tree.children.keys()) open.add(id);
  for (const id of folded) open.delete(id);
  return open;
};

const NONE: ReadonlySet<string> = new Set();

/** The List's open branches, as `useExpanded` keeps them, with what a search or a filter finds opened above it. */
export const useRevealed = (
  stored: {
    readonly expanded: ReadonlySet<string>;
    readonly toggle: (id: string, open: boolean) => void;
  },
  tree: ItemTree,
  narrowed: boolean,
): {
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (id: string, open: boolean) => void;
} => {
  const [folded, setFolded] = useState<ReadonlySet<string>>(NONE);
  // Cleared with the search: the next one opens what it finds again.
  if (!narrowed && folded !== NONE) setFolded(NONE);
  const expanded = useMemo(
    () => (narrowed ? revealed(stored.expanded, tree, folded) : stored.expanded),
    [narrowed, stored.expanded, tree, folded],
  );
  const { toggle: storedToggle } = stored;
  const toggle = useCallback(
    (id: string, open: boolean) => {
      if (!narrowed) {
        storedToggle(id, open);
        return;
      }
      setFolded((was) => {
        if (was.has(id) === !open) return was;
        const next = new Set(was);
        if (open) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [narrowed, storedToggle],
  );
  return useMemo(() => ({ expanded, toggle }), [expanded, toggle]);
};
