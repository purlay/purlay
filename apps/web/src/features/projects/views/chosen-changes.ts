/**
 * What the List, the Board and the list over every project do to their chosen items, from wherever it is asked: the bar, a chosen item's context menu, the
 * palette and a drag of chosen cards. What a change could not do stays chosen for Retry (`parts/chosen-run.ts`), and the items it
 * did are let go then. Where it did them all they stay chosen for the next change, but for those deleted.
 *
 * The bar waits while a change runs. One asked elsewhere meanwhile is made beside it, as a change of other items is, and leaves
 * what the bar says to the first.
 *
 * Why an item was left out stands beside it for as long as the bar says so.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useChosenRun, type ChosenRun, type Undone } from '../parts/chosen-run';
import type { RowChoice } from '../parts/row-choice';
import { useBulkChange, type ChangeChosen } from './bulk-changes';
import { focusWithBar, placeAfterDelete, useBulkDelete } from './bulk-delete';
import {
  useProjectDeletes,
  useProjectGround,
  type BulkGround,
  type DeleteGround,
} from './bulk-ground';
import type { ProjectWork, WorkActions } from './project-views';
import type { DrawnView } from './view-handle';

const NONE: readonly SnapshotItem[] = [];
const NO_IDS: ReadonlySet<string> = new Set();

/** Keeps what is said beside the items the bar speaks of, and lets it go with that. */
const useNotesKept = (undone: readonly string[], keepNotes: WorkActions['keepNotes']): void => {
  const ids = undone.join(' ');
  useEffect(() => {
    keepNotes(ids === '' ? NO_IDS : new Set(ids.split(' ')));
  }, [ids, keepNotes]);
  useEffect(
    () => (): void => {
      keepNotes(NO_IDS);
    },
    [keepNotes],
  );
};

export interface ChosenChanges extends Pick<ChosenRun<SnapshotItem>, 'waiting' | 'failure'> {
  /** The chosen items, as the project holds them now. */
  readonly items: readonly SnapshotItem[];
  readonly change: ChangeChosen;
  readonly remove: () => void;
}

/**
 * Deletes these items, lets them go from the choice, and gives the focus to what takes their place where it was nowhere or on
 * the bar: one the person put elsewhere meanwhile is left there.
 */
export const deleteAndPlace = async ({
  deleteMany,
  ids,
  next,
  view,
  letGo,
}: {
  readonly deleteMany: (ids: ReadonlySet<string>) => Promise<Undone>;
  readonly ids: readonly string[];
  /** The item that takes their place; none where nothing is left. */
  readonly next: string | undefined;
  readonly view: DrawnView;
  readonly letGo: RowChoice['letGo'];
}): Promise<Undone> => {
  const end = await deleteMany(new Set(ids));
  if (end.ids.length > 0) return end;
  const placed = !focusWithBar();
  letGo(ids);
  if (!placed) placeAfterDelete(next, view);
  return end;
};

/** The same on whatever ground the items stand (`bulk-ground.ts`). */
export const useChosenOn = ({
  ground,
  deletes,
  view,
  items,
  letGo,
  focusAfter,
}: {
  readonly ground: BulkGround;
  readonly deletes: DeleteGround;
  readonly view: DrawnView;
  /** The chosen items, as the list holds them now. */
  readonly items: readonly SnapshotItem[];
  readonly letGo: RowChoice['letGo'];
  /** The item the focus goes to once the chosen ones are deleted; none where nothing is left. */
  readonly focusAfter: () => string | undefined;
}): ChosenChanges & Pick<ChosenRun<SnapshotItem>, 'undone'> => {
  const bulk = useBulkChange(ground);
  const deleteMany = useBulkDelete(deletes);
  // Retry comes after the project was drawn anew: it asks what is held then.
  const latest = useRef({ bulk, deleteMany, focusAfter });
  latest.current = { bulk, deleteMany, focusAfter };
  const { run, waiting, failure, undone } = useChosenRun<SnapshotItem>({
    items,
    onSettled: (sent, notDone) => {
      if (notDone.length > 0) letGo(sent.filter((itemId) => !notDone.includes(itemId)));
    },
  });
  const removeAll = (chosen: readonly SnapshotItem[]): Promise<Undone> =>
    deleteAndPlace({
      deleteMany: latest.current.deleteMany,
      ids: chosen.map((item) => item.id),
      next: latest.current.focusAfter(),
      view,
      letGo,
    });
  return {
    items,
    waiting,
    failure,
    undone,
    change: async (given, step, said): Promise<void> => {
      if (waiting !== null) {
        await bulk(given, step, said);
        return;
      }
      const order = given.map((item) => item.id);
      await run(async (chosen) => {
        const now = new Map(chosen.map((item) => [item.id, item]));
        const asked = order.flatMap((itemId) => now.get(itemId) ?? []);
        return (await latest.current.bulk(asked, step, said)).undone;
      });
    },
    remove: (): void => {
      void (waiting === null ? run(removeAll, 'delete') : removeAll(items));
    },
  };
};

export const useChosenChanges = ({
  work,
  actions,
  choice: { selected, letGo },
  focusAfter,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly choice: Pick<RowChoice, 'letGo'> & { readonly selected: ReadonlySet<string> };
  readonly focusAfter: () => string | undefined;
}): ChosenChanges => {
  const held = work.allItems ?? work.items;
  const items = useMemo(
    () => (selected.size === 0 ? NONE : held.filter((item) => selected.has(item.id))),
    [held, selected],
  );
  const { undone, ...chosen } = useChosenOn({
    ground: useProjectGround(work, actions),
    deletes: useProjectDeletes(work, actions.view),
    view: actions.view,
    items,
    letGo,
    focusAfter,
  });
  useNotesKept(undone, actions.keepNotes);
  return chosen;
};
