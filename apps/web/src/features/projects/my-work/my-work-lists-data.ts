/**
 * The items the person made, or follows, a page of fifty at a time by when they were made (D-532). Read again on every return to
 * the window and with a change to any item, as My work is, so an item no longer the person's to see leaves it.
 */
import { useMemo } from 'react';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { BlockedBy, MyWorkList, WorkItem, WorkItemPage, WorkItemState } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useRefetchOnWindowFocus } from '../../../data/use-refetch-on-window-focus';
import { useProjectsApi } from '../projects-api';

const MINE_PAGE_SIZE = 50;

export interface MineListRead {
  readonly items: readonly WorkItem[];
  readonly blocked: Readonly<Record<string, BlockedBy>>;
}

/** The items of a list as they are held by now, for what outlives its rows. */
export const useHeldMineList = (
  list: MyWorkList,
  state: WorkItemState,
): (() => readonly WorkItem[]) => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return () =>
    client
      .getQueryData<InfiniteData<WorkItemPage>>(keys.myWorkList(workspace.id, list, state))
      ?.pages.flatMap((page) => page.data) ?? [];
};

export const useMineList = (
  list: MyWorkList,
  state: WorkItemState,
): {
  readonly read: UseInfiniteQueryResult<InfiniteData<WorkItemPage, string | undefined>>;
  /** Every page read so far, as one list; undefined until the first is. */
  readonly data: MineListRead | undefined;
} => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const read = useInfiniteQuery({
    queryKey: keys.myWorkList(workspace.id, list, state),
    queryFn: ({ pageParam, signal }) =>
      api.myWorkItems(
        workspace.id,
        {
          list,
          state,
          limit: MINE_PAGE_SIZE,
          ...(pageParam === undefined ? {} : { before: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  useRefetchOnWindowFocus(read.refetch);
  const pages = read.data?.pages;
  const data = useMemo(
    () =>
      pages === undefined
        ? undefined
        : {
            items: pages.flatMap((page) => page.data),
            blocked: Object.assign({}, ...pages.map((page) => page.blocked ?? {})) as Readonly<
              Record<string, BlockedBy>
            >,
          },
    [pages],
  );
  return { read, data };
};
