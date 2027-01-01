/**
 * The items of the list over every project as the cache holds them, and a change of many of them shown at once (D-511): one run
 * for the items of every project in it, as the server takes them (`many-changes.ts`). The list is read in pages and under more
 * than one filter, so an item is drawn on each that holds it, and one that none holds is no word of its being gone.
 *
 * An item is given to the run as the row a project's own list would have, an item of no project as No project draws it
 * (`no-project.ts`); what a run draws is put back on the item as the server sends it.
 */
import { useMemo } from 'react';
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import type { SnapshotItem, WorkItem, WorkItemPage } from '@purlay/types';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { keys } from '../../../data/keys';
import { savingItems } from '../../../data/project-cache';
import { useWorkspace } from '../../shell/workspace';
import { changesInFlight, owedRead } from '../changes-in-flight';
import { itemTurns } from '../item-turns';
import { manyChanges, type ChangeMany } from '../many-changes';
import { NO_PROJECT_ID, noProjectRow, noProjectServer, requestAnywhere } from '../no-project';
import { projectServer } from '../optimistic-change';
import { snapshotItemOf, type HeldRows } from '../project-store';
import { useProjectsApi } from '../projects-api';

type Pages = InfiniteData<WorkItemPage>;

/**
 * The row of each held item: the very one a run drew, where one did, by which its Undo knows what was refused under it
 * (`heldUnder`, #3139).
 */
const drawnRows = new WeakMap<WorkItem, SnapshotItem>();

/** An item as the runs over many take it. */
export const rowOfItem = (item: WorkItem): SnapshotItem => {
  const row = drawnRows.get(item) ?? snapshotItemOf(item) ?? noProjectRow(item);
  drawnRows.set(item, row);
  return row;
};

/** The item with what a run drew on its row. What an item of no project is given there is not its own. */
const drawnOn = (item: WorkItem, row: SnapshotItem): WorkItem => ({
  ...item,
  state: row.state,
  statusId: item.projectId === null ? item.statusId : row.statusId,
  priority: row.priority,
  assigneeId: row.assigneeId,
  dueOn: row.dueOn,
  estimateMinutes: row.estimateMinutes,
  updatedAt: row.updatedAt,
});

const newer = (one: WorkItem | undefined, other: WorkItem): WorkItem =>
  one !== undefined && one.updatedAt >= other.updatedAt ? one : other;

export interface HeldAllItems extends HeldRows {
  /** Every item some page holds, the newest copy of each. */
  readonly items: () => ReadonlyMap<string, WorkItem>;
  /** The project the item was last seen in, `null` for none; `undefined` for one never held. */
  readonly projectIdOf: (itemId: string) => string | null | undefined;
}

const heldAllItems = (client: QueryClient, workspaceId: string): HeldAllItems => {
  const family = { queryKey: keys.allItems(workspaceId) };
  const homes = new Map<string, string | null>();
  const heldCopies = (): readonly WorkItem[] =>
    client
      .getQueriesData<Pages>(family)
      .flatMap(([, held]) => held?.pages.flatMap((page) => page.data) ?? []);
  // A run asks for each of its items by itself: the pages are walked once for as long as they stay the same.
  let walked: { readonly of: readonly Pages[]; readonly items: ReadonlyMap<string, WorkItem> } = {
    of: [],
    items: new Map(),
  };
  const items = (): ReadonlyMap<string, WorkItem> => {
    const held = client.getQueriesData<Pages>(family).flatMap(([, data]) => data ?? []);
    if (held.length === walked.of.length && held.every((each, at) => each === walked.of[at]))
      return walked.items;
    const found = new Map<string, WorkItem>();
    for (const { pages } of held)
      for (const page of pages)
        for (const item of page.data) {
          const kept = newer(found.get(item.id), item);
          found.set(item.id, kept);
          homes.set(item.id, kept.projectId);
        }
    walked = { of: held, items: found };
    return found;
  };
  return {
    items,
    projectIdOf: (itemId): string | null | undefined => {
      const held = items().get(itemId);
      return held === undefined ? homes.get(itemId) : held.projectId;
    },
    rowOf: (itemId): SnapshotItem | undefined => {
      const held = items().get(itemId);
      return held === undefined ? undefined : rowOfItem(held);
    },
    patch: (...rows): void => {
      const drawn = new Map(rows.map((row) => [row.id, row]));
      client.setQueriesData<Pages>(family, (held) =>
        held === undefined
          ? undefined
          : {
              ...held,
              pages: held.pages.map((page) =>
                page.data.some((item) => drawn.has(item.id))
                  ? {
                      ...page,
                      data: page.data.map((item) => {
                        const row = drawn.get(item.id);
                        return row === undefined ? item : drawnOn(item, row);
                      }),
                    }
                  : page,
              ),
            },
      );
      // Once they are in the cache, which holds copies of what it is given.
      for (const item of heldCopies()) {
        const row = drawn.get(item.id);
        if (row !== undefined) drawnRows.set(item, row);
      }
    },
    // Its bar changes neither labels nor a project's own fields.
    definitions: () => ({ labels: undefined, fields: undefined }),
    stopReading: (): void => {
      void client.cancelQueries(family);
    },
    readAgain: () => client.invalidateQueries(family),
  };
};

const allItemsChanges = (
  client: QueryClient,
  api: ProjectsApi,
  workspaceId: string,
): { readonly held: HeldAllItems; readonly changeMany: ChangeMany } => {
  const held = heldAllItems(client, workspaceId);
  const flight = changesInFlight(held.definitions);
  const turns = itemTurns((itemId, request) => api.updateWorkItem(workspaceId, itemId, request));
  const owed = owedRead(held.readAgain, flight.none);
  const rowsIn = (projectId: string): Promise<readonly SnapshotItem[]> =>
    (projectId === NO_PROJECT_ID ? noProjectServer : projectServer)(
      api,
      workspaceId,
      projectId,
    ).readAll();
  return {
    held,
    changeMany: async (changes, options): ReturnType<ChangeMany> => {
      const projectIds = [
        ...new Set(changes.map(({ from }) => held.projectIdOf(from.id) ?? NO_PROJECT_ID)),
      ];
      const run = manyChanges({
        workspaceId,
        api,
        shape: requestAnywhere,
        // Asked only where an item was changed meanwhile. A project that cannot be read leaves its own items refused, no others.
        readAll: async () =>
          (await Promise.allSettled(projectIds.map(rowsIn))).flatMap((read) =>
            read.status === 'fulfilled' ? read.value : [],
          ),
        rows: held,
        flight,
        turns,
        owed,
        onMoveBack: () => undefined,
      });
      // A save of each project's items, as one made on its own List is: no read of them lands over it (D-514).
      const saved = projectIds.map((projectId) => savingItems(client, workspaceId, projectId));
      try {
        return await run(changes, options);
      } finally {
        for (const over of saved) over();
      }
    },
  };
};

export const useAllItemsChanges = (): ReturnType<typeof allItemsChanges> => {
  const client = useQueryClient();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useMemo(() => allItemsChanges(client, api, workspace.id), [client, api, workspace.id]);
};
