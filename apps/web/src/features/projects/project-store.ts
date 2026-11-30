/**
 * A project's snapshot in the client's cache (D-366, design §6.25): every item of the project in the compact shape, read once
 * and held, read again on focus — the browser asks with the answer's `ETag` and is told `304` while nothing changed, so an
 * unchanged project costs no body — and patched one row at a time when an item's answer arrives, so a view moves that row and
 * no other. Its key is in the items' family (`keys.workItems`), so whatever reads the items again reads it too.
 */
import { useQuery, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ProjectSnapshot, SnapshotItem, WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

export const projectSnapshotKey = (workspaceId: string, projectId: string) =>
  [...keys.workItems(workspaceId), 'snapshot', projectId] as const;

/** The project's items, read again whenever the window comes back into focus: a `304` while nothing changed. */
export const useProjectSnapshot = (projectId: string): UseQueryResult<ProjectSnapshot> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: projectSnapshotKey(workspace.id, projectId),
    queryFn: ({ signal }) => api.projectSnapshot(workspace.id, projectId, signal),
    // Asked again on every return to the window, however fresh: the browser makes an unchanged project a `304`.
    refetchOnWindowFocus: 'always',
  });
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
  client.setQueryData<ProjectSnapshot>(projectSnapshotKey(workspaceId, projectId), (held) =>
    held === undefined ? held : { ...held, items: next(held.items) },
  );
};

/** One row replaced in place, or added in the order items were made (by id). */
export const patchSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  row: SnapshotItem,
): void => {
  change(client, workspaceId, projectId, (items) => {
    const at = items.findIndex((item) => item.id === row.id);
    if (at !== -1) return items.with(at, row);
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
