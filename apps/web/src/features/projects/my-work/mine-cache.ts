/**
 * What My work holds of the person's items, changed in one place: the assigned work, and the pages of the items they made and
 * follow (D-532). The same item may stand in all three, so a finish or a date drawn at once is drawn in each.
 */
import { useMemo } from 'react';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { WorkItem, WorkItemPage } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { tookAway } from '../taken-away';
import type { MyWorkRead } from './my-work-read';

/** What becomes of an item where it is drawn: the item as it is now, or `null`, off the list. */
export type ItemPatch = (item: WorkItem) => WorkItem | null;

export interface MineCache {
  /** Stops the reads on their way, which would draw the items from before a change. */
  readonly hold: () => void;
  readonly patch: (patches: ReadonlyMap<string, ItemPatch>) => void;
}

const patched = (items: readonly WorkItem[], patches: ReadonlyMap<string, ItemPatch>): WorkItem[] =>
  items.flatMap((each) => {
    const patch = patches.get(each.id);
    const next = patch === undefined ? each : patch(each);
    if (next !== null) return [next];
    tookAway(each.id, each.updatedAt);
    return [];
  });

export const useMineCache = (): MineCache => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return useMemo(() => {
    const assigned = keys.myWork(workspace.id);
    const lists = keys.myWorkLists(workspace.id);
    return {
      hold: (): void => {
        void client.cancelQueries({ queryKey: assigned });
        void client.cancelQueries({ queryKey: lists });
      },
      patch: (patches): void => {
        client.setQueryData<MyWorkRead>(assigned, (data) =>
          data === undefined ? data : { ...data, items: patched(data.items, patches) },
        );
        client.setQueriesData<InfiniteData<WorkItemPage>>({ queryKey: lists }, (data) =>
          data === undefined
            ? data
            : {
                ...data,
                pages: data.pages.map((page) => ({ ...page, data: patched(page.data, patches) })),
              },
        );
      },
    };
  }, [client, workspace.id]);
};
