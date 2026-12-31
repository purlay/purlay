/**
 * The list over every project from the server (D-550): a page at a time, filtered and ordered there. A page read again, after a
 * change told live or on the way back to the window, walks the cursors from the start, so no row comes twice and none jumps; an
 * item whose day moved between two pages is still drawn once.
 */
import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import type { WorkItem, WorkItemPage } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { requestOf, type ListState } from './view-model';

const ALL_ITEMS_PAGE_SIZE = 100;

export interface AllItems {
  /** `undefined` until the first page is read. */
  readonly items: readonly WorkItem[] | undefined;
  /** Every page is read: the items are the whole list, and their number may be said. */
  readonly whole: boolean;
  /** The rows of the filter before, drawn while the one asked for is read. */
  readonly stale: boolean;
  readonly error: unknown;
  readonly isError: boolean;
  readonly loadingMore: boolean;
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
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = query;
  return {
    items,
    whole: pages !== undefined && !hasNextPage && !query.isPlaceholderData,
    stale: query.isPlaceholderData,
    error: query.error,
    isError: query.isError,
    loadingMore: isFetchingNextPage,
    moreFailed: isFetchNextPageError,
    loadMore: (): void => {
      // A page on its way is waited for: asking again would cancel it and start over.
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    retry: (): void => {
      void (isFetchNextPageError ? fetchNextPage() : refetch());
    },
  };
};
