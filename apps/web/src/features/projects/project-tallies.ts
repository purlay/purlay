/**
 * What a project's screen says of all its items: who has them, how many are done and how many late, the current stage and what
 * blocks what. Each is read on every change of an item at 5 000 items, so each is worked out from its last answer and the rows a
 * patch replaced, as the snapshot tells them (`rowChangesBetween`), and stays the same object while it says the same: what it is
 * drawn in is not drawn again for a change that leaves it as it was (D-369).
 */
import { useMemo, useRef } from 'react';
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import { rowChangesBetween } from './project-store';

/** The people items are assigned to, in the order their first item comes. */
const assigneesOf = (items: readonly SnapshotItem[]): string[] => {
  const seen = new Set<string>();
  for (const item of items) if (item.assigneeId !== null) seen.add(item.assigneeId);
  return [...seen];
};

/** The ids of the people with items in the project, in the order their first item comes: the same list while nobody's items changed hands. */
export const useAssigneeIds = (items: readonly SnapshotItem[]): readonly string[] => {
  const kept = useRef<readonly string[]>([]);
  const keptFrom = useRef<readonly SnapshotItem[]>([]);
  return useMemo(() => {
    const was = keptFrom.current;
    keptFrom.current = items;
    // The rows a patch replaced, as the snapshot tells them: the list as it was while none of them changed hands.
    const told = was.length > 0 ? rowChangesBetween(was, items) : undefined;
    if (told !== undefined) {
      if (told.every((change) => change.was.assigneeId === change.now.assigneeId))
        return kept.current;
    } else if (was.length === items.length && was.length > 0) {
      // Rows in the same places whose assignees all stayed: the list as it was, without a pass over every item.
      let moved = false;
      for (let at = 0; at < items.length && !moved; at++) {
        const before = was[at];
        const now = items[at];
        moved =
          before !== now && (before?.id !== now?.id || before?.assigneeId !== now?.assigneeId);
      }
      if (!moved) return kept.current;
    }
    const next = assigneesOf(items);
    const same =
      next.length === kept.current.length && next.every((id, at) => id === kept.current[at]);
    if (!same) kept.current = next;
    return kept.current;
  }, [items]);
};

/** How many of the project's tasks and sub-tasks are done, of how many: its stages and other containers are not counted. */
export interface Progress {
  readonly done: number;
  readonly total: number;
}

/**
 * The project's progress read from its items as the screen holds them, so a status changed in a view moves the header at once
 * (G0c PM-9): the project's own counts are read once and were not read again after a change. The same rule as the server's
 * `itemCounts`.
 */
const progressOf = (
  project: Pick<ProjectDetail, 'types'>,
  items: readonly SnapshotItem[],
): Progress => {
  const containers = new Set(project.types.filter((type) => type.contains).map((type) => type.id));
  let total = 0;
  let done = 0;
  for (const item of items) {
    if (containers.has(item.typeId)) continue;
    total += 1;
    if (item.state === 'done') done += 1;
  }
  return { done, total };
};

/**
 * The project's progress after a change: from the last count, the rows a patch replaced weighed again; counted whole
 * (`progressOf`) for anything else.
 */
export const useProgress = (
  project: Pick<ProjectDetail, 'types'> | undefined,
  items: readonly SnapshotItem[],
): Progress => {
  const kept = useRef<{
    readonly project: Pick<ProjectDetail, 'types'>;
    readonly items: readonly SnapshotItem[];
    readonly progress: Progress;
  } | null>(null);
  return useMemo(() => {
    if (project === undefined) return { done: 0, total: 0 };
    const was = kept.current;
    const told = was?.project === project ? rowChangesBetween(was.items, items) : undefined;
    let { done, total } =
      told === undefined || was === null ? progressOf(project, items) : was.progress;
    if (told !== undefined && told.length > 0) {
      const containers = new Set(
        project.types.filter((type) => type.contains).map((type) => type.id),
      );
      const weight = (item: SnapshotItem): Progress =>
        containers.has(item.typeId)
          ? { done: 0, total: 0 }
          : { done: item.state === 'done' ? 1 : 0, total: 1 };
      for (const change of told) {
        const before = weight(change.was);
        const after = weight(change.now);
        done += after.done - before.done;
        total += after.total - before.total;
      }
    }
    // The same numbers keep the same object, so the head is not drawn again for a change between two open statuses.
    const progress =
      was?.progress.done === done && was.progress.total === total ? was.progress : { done, total };
    kept.current = { project, items, progress };
    return progress;
  }, [project, items]);
};
