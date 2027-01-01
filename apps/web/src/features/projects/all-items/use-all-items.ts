/**
 * The list over every project from the server (D-550): a page at a time, filtered and ordered there. A page read again, after a
 * change told live or on the way back to the window, walks the cursors from the start, so no row comes twice and none jumps; an
 * item whose day moved between two pages is still drawn once.
 */
import { useMemo } from 'react';
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type { WorkItem, WorkItemPage } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { requestOf, type ListState } from './view-model';

const ALL_ITEMS_PAGE_SIZE = 100;

export interface AllItems {
  /** `undefined` until the first page is read. */
  readonly items: readonly WorkItem[] | undefined;
  /** The items as the cache holds them now, for what is asked once the list is drawn no more. */
  readonly heldNow: () => readonly WorkItem[];
  /** Every page is read: the items are the whole list, and their number may be said. */
  readonly whole: boolean;
  /** The rows of the filter before, drawn while the one asked for is read. */
  readonly stale: boolean;
  readonly error: unknown;
  readonly isError: boolean;
  /** The next page was refused; what is read stays. */
  readonly moreFailed: boolean;
  readonly loadMore: () => void;
  readonly retry: () => void;
}

const distinct = (pages: readonly WorkItemPage[]): readonly WorkItem[] => {
  const seen = new Map<string, WorkItem>();
  for (const page of pages) for (const item of page.data) seen.set(item.id, item);
  return [...seen.values()];
};

/** `enabled` waits for a saved view's own filter to be read: the wrong list is never asked for first. */
export const useAllItems = (state: ListState, enabled = true): AllItems => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const asked = requestOf(state);
  const query = useInfiniteQuery({
    queryKey: keys.allItems(workspace.id, asked),
    queryFn: ({ pageParam, signal }) =>
      api.allItems(
        workspace.id,
        {
          ...asked,
          limit: ALL_ITEMS_PAGE_SIZE,
          ...(pageParam === undefined ? {} : { after: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    refetchOnWindowFocus: 'always',
    // The rows stay while another filter's first page is on its way, rather than a skeleton between two lists.
    placeholderData: keepPreviousData,
  });
  const pages = query.data?.pages;
  const items = useMemo(() => (pages === undefined ? undefined : distinct(pages)), [pages]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, refetch } = query;
  return {
    items,
    heldNow: () =>
      distinct(
        client.getQueryData<InfiniteData<WorkItemPage>>(keys.allItems(workspace.id, asked))
          ?.pages ?? [],
      ),
    whole: pages !== undefined && !hasNextPage && !query.isPlaceholderData,
    stale: query.isPlaceholderData,
    error: query.error,
    isError: query.isError,
    moreFailed: isFetchNextPageError,
    loadMore: (): void => {
      // A read on its way is waited for: asking would cancel it, a further page or what changed since the pages were read.
      if (hasNextPage && !isFetching) void fetchNextPage();
    },
    retry: (): void => {
      void (isFetchNextPageError ? fetchNextPage() : refetch());
    },
  };
};
