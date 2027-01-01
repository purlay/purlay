/**
 * What My work holds of the person's items, changed in one place: the assigned work, and the pages of the items they made and
 * follow (D-532). The same item may stand in all three, so a finish or a date drawn at once is drawn in each.
 */
import { useMemo } from 'react';
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import type { WorkItem, WorkItemPage } from '@purlay/types';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { itemTurns, type ItemTurns } from '../item-turns';
import { useProjectsApi } from '../projects-api';
import { tookAway } from '../taken-away';
import type { MyWorkRead } from './my-work-read';

/** What becomes of an item where it is drawn: the item as it is now, or `null`, off the list. */
type ItemPatch = (item: WorkItem) => WorkItem | null;

/** What a change shows on an item. */
type Shown = Partial<WorkItem>;

/** The items a change was taken for, each as the answer leaves what the server held of it. */
type Taken = ReadonlyMap<string, (held: WorkItem) => WorkItem>;

/**
 * Ends a change: what was taken, every other item of it refused; drawn unless the person is gone. Answers what the server held of
 * each item before it, which is what its Undo puts back. The last to end has the items read again.
 */
type EndChange = (taken: Taken, drawn?: boolean) => ReadonlyMap<string, WorkItem>;

export interface MineCache {
  /**
   * A change drawn at once, until it is ended. Two of one item may be on their way together: the second was made of the row with
   * the first drawn on it, which the server may refuse (#3139). Each is sent in its turn (`turns`), so they end in their order.
   */
  readonly begin: (
    changes: readonly { readonly item: WorkItem; readonly shown: Shown }[],
  ) => EndChange;
  readonly patch: (patches: ReadonlyMap<string, ItemPatch>) => void;
  /** An item's requests, one after the other (D-366): an answer is never older than the one before it. */
  readonly turns: ItemTurns;
  /**
   * Reads the sidebar's count, the projects' screens and this list again, unless a change is still on its way, which the read
   * would draw over: the last to end reads them.
   */
  readonly readAgain: () => void;
}

/** An item with changes on their way: what the server last held of it, and what each of them shows, in their order. */
interface OnTheWay {
  readonly held: WorkItem;
  readonly shown: readonly { readonly of: object; readonly shown: Shown }[];
}

/** A workspace's items with changes on their way, and the turns those are sent in. */
interface Changing {
  readonly waiting: Map<string, OnTheWay>;
  readonly turns: ItemTurns;
}

/** By the cache that draws them, then by workspace: a row's own change and the bar's are of the same items. */
const changing = new WeakMap<QueryClient, Map<string, Changing>>();
const changingIn = (
  client: QueryClient,
  api: Pick<ProjectsApi, 'updateWorkItem'>,
  workspaceId: string,
): Changing => {
  const all = changing.get(client) ?? new Map<string, Changing>();
  changing.set(client, all);
  const now = all.get(workspaceId) ?? {
    waiting: new Map<string, OnTheWay>(),
    turns: itemTurns((itemId, request) => api.updateWorkItem(workspaceId, itemId, request)),
  };
  all.set(workspaceId, now);
  return now;
};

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
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useMemo(() => {
    const assigned = keys.myWork(workspace.id);
    const lists = keys.myWorkLists(workspace.id);
    const { waiting, turns } = changingIn(client, api, workspace.id);
    const readAgain = (): void => {
      if (waiting.size === 0)
        void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    };
    const patch: MineCache['patch'] = (patches) => {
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
    };
    const begin: MineCache['begin'] = (changes) => {
      const change = {};
      // Stops the reads on their way, which would draw the items from before the change.
      void client.cancelQueries({ queryKey: assigned });
      void client.cancelQueries({ queryKey: lists });
      for (const { item, shown } of changes) {
        const now = waiting.get(item.id) ?? { held: item, shown: [] };
        waiting.set(item.id, { ...now, shown: [...now.shown, { of: change, shown }] });
      }
      patch(
        new Map(
          changes.map(({ item, shown }) => [item.id, (each): WorkItem => ({ ...each, ...shown })]),
        ),
      );
      return (taken, drawn = true) => {
        const before = new Map<string, WorkItem>();
        const patches = new Map<string, ItemPatch>();
        for (const { item, shown } of changes) {
          const now = waiting.get(item.id);
          if (now === undefined) continue;
          const answer = taken.get(item.id);
          const held = answer?.(now.held) ?? now.held;
          const left = now.shown.filter((each) => each.of !== change);
          if (left.length === 0) waiting.delete(item.id);
          else waiting.set(item.id, { held, shown: left });
          before.set(item.id, now.held);
          // One finished is off the list.
          const isOff = answer !== undefined && shown.state === 'done';
          const row = left.reduce((drawnSoFar, each) => ({ ...drawnSoFar, ...each.shown }), held);
          patches.set(item.id, () => (isOff ? null : row));
        }
        if (drawn) {
          patch(patches);
          readAgain();
        }
        return before;
      };
    };
    return { begin, patch, turns, readAgain };
  }, [client, api, workspace.id]);
};
