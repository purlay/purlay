/**
 * A project's snapshot in the client's cache (D-366, design §6.25): every item of the project in the compact shape, read once
 * and held, read again on focus — the browser asks with the answer's `ETag` and is told `304` while nothing changed, so an
 * unchanged project costs no body — and patched one row at a time when an item's answer arrives, so a view moves that row and
 * no other. Its key is in the items' family (`keys.workItems`), so whatever reads the items again reads it too.
 */
import {
  defaultScheduler,
  notifyManager,
  replaceEqualDeep,
  useQuery,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { ProjectSnapshot, SnapshotItem, WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

export const projectSnapshotKey = (workspaceId: string, projectId: string) =>
  [...keys.workItems(workspaceId), 'snapshot', projectId] as const;

/**
 * Reads a query again when the window itself takes the focus back (G0c CO-P9). The query's own `refetchOnWindowFocus` hears
 * only a tab shown again (`visibilitychange`); a person who comes back from another window in front of the browser, the tab
 * never hidden, was shown the list as it was. A read already on its way is not asked twice.
 */
export const useRefetchOnWindowFocus = (refetch: UseQueryResult['refetch']): void => {
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    const again = (): void => {
      void latest.current({ cancelRefetch: false });
    };
    window.addEventListener('focus', again);
    return (): void => {
      window.removeEventListener('focus', again);
    };
  }, []);
};

/** The project's items, read again whenever the window comes back into focus: a `304` while nothing changed. */
export const useProjectSnapshot = (projectId: string): UseQueryResult<ProjectSnapshot> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const snapshot = useQuery({
    queryKey: projectSnapshotKey(workspace.id, projectId),
    queryFn: ({ signal }) => api.projectSnapshot(workspace.id, projectId, signal),
    // Asked again on every return to the window, however fresh: the browser makes an unchanged project a `304`.
    refetchOnWindowFocus: 'always',
    // A patch already keeps every row it does not touch the same object: it is held as it is, not walked row by row against
    // the last one. A read from the server is shared as usual, so a `304`'s rows stay the objects drawn.
    structuralSharing: (held, next) => (isPatched(next) ? next : replaceEqualDeep(held, next)),
  });
  useRefetchOnWindowFocus(snapshot.refetch);
  // The rows' places are found once the snapshot is read, while the page is idle, not by the first change made in it.
  const items = snapshot.data?.items;
  useEffect(() => {
    if (items === undefined) return;
    const place = (): void => {
      positionsOf(items);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(place);
      return (): void => {
        window.cancelIdleCallback(handle);
      };
    }
    const handle = window.setTimeout(place, 0);
    return (): void => {
      window.clearTimeout(handle);
    };
  }, [items]);
  return snapshot;
};

/**
 * Where each item sits in a snapshot's items, beside the array: a patch finds its row without walking 5 000 of them, and a row
 * replaced in place keeps every position, so the next array inherits them (D-369).
 */
const positions = new WeakMap<readonly SnapshotItem[], ReadonlyMap<string, number>>();
const positionsOf = (items: readonly SnapshotItem[]): ReadonlyMap<string, number> => {
  const known = positions.get(items);
  if (known !== undefined) return known;
  const made = new Map(items.map((item, at) => [item.id, at] as const));
  positions.set(items, made);
  return made;
};

/** The snapshots this module made by a patch. */
const patched = new WeakSet<object>();
const isPatched = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && patched.has(data);

/** A row of the held items, by its id. */
export const snapshotRowOf = (
  items: readonly SnapshotItem[],
  itemId: string,
): SnapshotItem | undefined => {
  const at = positionsOf(items).get(itemId);
  return at === undefined ? undefined : items[at];
};

/** An item's answer as its row of the snapshot; none for an item in no project, which no snapshot holds. */
export const snapshotItemOf = (item: WorkItem): SnapshotItem | null =>
  item.projectId === null || item.typeId === null || item.statusId === null || item.number === null
    ? null
    : {
        id: item.id,
        number: item.number,
        priority: item.priority,
        commentCount: item.commentCount,
        parentId: item.parentId,
        depth: item.depth,
        typeId: item.typeId,
        title: item.title,
        state: item.state,
        statusId: item.statusId,
        assigneeId: item.assigneeId,
        startsOn: item.startsOn,
        dueOn: item.dueOn,
        estimateMinutes: item.estimateMinutes,
        remainingMinutes: item.remainingMinutes,
        completedAt: item.completedAt,
        updatedAt: item.updatedAt,
        updatedBy: item.updatedBy,
      };

/** Changes the held snapshot of one project, if it was read; leaves every row it does not touch the same object. */
const change = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  next: (items: readonly SnapshotItem[]) => SnapshotItem[],
): void => {
  // Drawn in the turn that made it (D-369): the cache tells its readers after a `setTimeout`, which put a status change's row
  // behind the menu's closing and every other task of the key press — a third of its time at 4× CPU. Told at the end of this
  // turn instead, the row is drawn with the menu closing, in the same frame.
  notifyManager.setScheduler(queueMicrotask);
  try {
    client.setQueryData<ProjectSnapshot>(projectSnapshotKey(workspaceId, projectId), (held) => {
      if (held === undefined) return held;
      const made = { ...held, items: next(held.items) };
      patched.add(made);
      return made;
    });
  } finally {
    notifyManager.setScheduler(defaultScheduler);
  }
};

/** One row replaced in place, or added in the order items were made (by id). */
export const patchSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  row: SnapshotItem,
): void => {
  change(client, workspaceId, projectId, (items) => {
    const known = positionsOf(items);
    const at = known.get(row.id);
    if (at !== undefined) {
      const replaced = items.with(at, row);
      positions.set(replaced, known);
      return replaced;
    }
    const before = items.findIndex((item) => item.id > row.id);
    return before === -1 ? [...items, row] : items.toSpliced(before, 0, row);
  });
};

/** One row taken out: the item was deleted, or moved to another project or out of every one. */
export const removeFromSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  itemId: string,
): void => {
  change(client, workspaceId, projectId, (items) => items.filter((item) => item.id !== itemId));
};
