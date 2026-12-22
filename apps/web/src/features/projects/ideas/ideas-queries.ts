/**
 * Fikirler's reads and the changes a person makes, over the ideas' cache family (`keys.ideas`, D-450). Projects has no live
 * feed: a list is read when shown and again when the window comes back, and every change of this client puts the idea the
 * server answered into each list and into the open idea at once, so the row and the panel agree without a second read. A
 * decision moves an idea between tabs, so it reads the lists again.
 */
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
  type UseInfiniteQueryResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  PAGE_LIMIT,
  type Idea,
  type IdeaDetailAnswer,
  type IdeaPage,
  type IdeaSummary,
} from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useIdeasApi } from './ideas-api';
import type { IdeasAddress } from './ideas-model';

type IdeaPages = InfiniteData<IdeaPage, string | undefined>;

/** What the rail counts, asked only where it is drawn (a decider's rail, D-451). */
export const useIdeaSummary = (enabled: boolean): UseQueryResult<IdeaSummary> => {
  const api = useIdeasApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.ideaSummary(workspace.id),
    queryFn: ({ signal }) => api.ideaSummary(workspace.id, signal),
    enabled,
  });
};

/** A tab's list, in its order and filters, a page of the most the server sends at a time. */
export const useIdeaList = (
  address: Pick<IdeasAddress, 'tab' | 'sort' | 'kind' | 'source'>,
  enabled = true,
): UseInfiniteQueryResult<IdeaPages> => {
  const api = useIdeasApi();
  const { workspace } = useWorkspace();
  const { tab, sort, kind, source } = address;
  return useInfiniteQuery({
    queryKey: keys.ideaList(workspace.id, tab, sort, kind ?? '', source ?? ''),
    queryFn: ({ pageParam, signal }) =>
      api.ideas(
        workspace.id,
        {
          view: tab,
          sort,
          limit: PAGE_LIMIT.max,
          ...(kind === null ? {} : { kind }),
          ...(source === null ? {} : { source }),
          ...(pageParam === undefined ? {} : { cursor: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
};

/** One idea with its notes and history, for the panel. */
export const useIdeaDetail = (ideaId: string | null): UseQueryResult<IdeaDetailAnswer> => {
  const api = useIdeasApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.idea(workspace.id, ideaId ?? ''),
    queryFn: ({ signal }) => api.idea(workspace.id, ideaId ?? '', signal),
    enabled: ideaId !== null,
  });
};

/**
 * The idea a chat message became, or `null`: asked as the message's menu opens (D-460), so the menu offers "Fikri aç" for a
 * message somebody already turned into an idea. Asked again on each opening, never kept past it: another person may convert
 * the message, or undo theirs, between two openings.
 */
export const useIdeaOfMessage = (
  messageId: string,
  enabled: boolean,
): UseQueryResult<Idea | null> => {
  const api = useIdeasApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.ideaOfMessage(workspace.id, messageId),
    queryFn: ({ signal }) => api.ideaOfMessage(workspace.id, messageId, signal),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
};

/** The idea as a list already holds it, so the panel draws its head before its notes and history arrive. */
export const listedIdea = (
  client: QueryClient,
  workspaceId: string,
  ideaId: string,
): Idea | undefined => {
  for (const [, pages] of client.getQueriesData<IdeaPages>({
    queryKey: [...keys.ideas(workspaceId), 'list'],
  })) {
    const found = pages?.pages.flatMap((page) => page.data).find((idea) => idea.id === ideaId);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** Puts the idea the server answered in every list that holds it and in its open panel. */
export const putIdea = (client: QueryClient, workspaceId: string, idea: Idea): void => {
  client.setQueriesData<IdeaPages>({ queryKey: [...keys.ideas(workspaceId), 'list'] }, (pages) =>
    pages === undefined
      ? pages
      : {
          ...pages,
          pages: pages.pages.map((page) => ({
            ...page,
            data: page.data.map((each) => (each.id === idea.id ? idea : each)),
          })),
        },
  );
  client.setQueryData<IdeaDetailAnswer>(keys.idea(workspaceId, idea.id), (detail) =>
    detail === undefined ? detail : { ...detail, idea },
  );
};
