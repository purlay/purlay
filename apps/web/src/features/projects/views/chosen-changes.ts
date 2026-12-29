/**
 * What the List and the Board do to their chosen items, from wherever it is asked: the bar, a chosen item's context menu, the
 * palette and a drag of chosen cards. What a change could not do stays chosen for Retry (`parts/chosen-run.ts`), and the items it
 * did are let go then. Where it did them all they stay chosen for the next change, but for those deleted.
 *
 * The bar waits while a change runs. One asked elsewhere meanwhile is made beside it, as a change of other items is, and leaves
 * what the bar says to the first.
 */
import { useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useChosenRun, type ChosenRun, type Undone } from '../parts/chosen-run';
import type { RowChoice } from '../parts/row-choice';
import { useBulkChange, type ChangeChosen } from './bulk-changes';
import { focusWithBar, placeAfterDelete, useBulkDelete } from './bulk-delete';
import type { ProjectWork, WorkActions } from './project-views';

const NONE: readonly SnapshotItem[] = [];

export interface ChosenChanges extends Pick<ChosenRun<SnapshotItem>, 'waiting' | 'failure'> {
  /** The chosen items, as the project holds them now. */
  readonly items: readonly SnapshotItem[];
  readonly change: ChangeChosen;
  readonly remove: () => void;
}

export const useChosenChanges = ({
  work,
  actions,
  choice: { selected, letGo },
  focusAfter,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly choice: Pick<RowChoice, 'letGo'> & { readonly selected: ReadonlySet<string> };
  /** The item the focus goes to once the chosen ones are deleted; none where nothing is left. */
  readonly focusAfter: () => string | undefined;
}): ChosenChanges => {
  const bulk = useBulkChange(work, actions);
  const deleteMany = useBulkDelete(work, actions.focusItem);
  // Retry comes after the project was drawn anew: it asks what is held then.
  const latest = useRef({ bulk, deleteMany, focusAfter });
  latest.current = { bulk, deleteMany, focusAfter };
  const held = work.allItems ?? work.items;
  const items = useMemo(
    () => (selected.size === 0 ? NONE : held.filter((item) => selected.has(item.id))),
    [held, selected],
  );
  const { run, waiting, failure } = useChosenRun<SnapshotItem>({
    items,
    onSettled: (sent, undone) => {
      if (undone.length > 0) letGo(sent.filter((itemId) => !undone.includes(itemId)));
    },
  });
  const removeAll = async (chosen: readonly SnapshotItem[]): Promise<Undone> => {
    const next = latest.current.focusAfter();
    const ids = chosen.map((item) => item.id);
    const undone = await latest.current.deleteMany(new Set(ids));
    if (undone.ids.length > 0) return undone;
    const placed = !focusWithBar();
    letGo(ids);
    if (!placed) placeAfterDelete(next, actions.focusItem);
    return undone;
  };
  return {
    items,
    waiting,
    failure,
    change: async (given, step, said): Promise<void> => {
      if (waiting) {
        await bulk(given, step, said);
        return;
      }
      const order = given.map((item) => item.id);
      await run(async (chosen) => {
        const now = new Map(chosen.map((item) => [item.id, item]));
        const asked = order.flatMap((itemId) => now.get(itemId) ?? []);
        const { undone } = await latest.current.bulk(asked, step, said);
        return undone;
      });
    },
    remove: (): void => {
      void (waiting ? removeAll(items) : run(removeAll, 'delete'));
    },
  };
};
