/** A trash read a page at a time, and again on every return to the window: what somebody else restored or deleted is seen then. */
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { TrashPage } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useRefetchOnWindowFocus } from '../../../data/use-refetch-on-window-focus';
import { useProjectsApi } from '../projects-api';

export const useTrash = (
  projectId: string | null,
): UseInfiniteQueryResult<InfiniteData<TrashPage, string | undefined>> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const trash = useInfiniteQuery({
    queryKey: keys.trash(workspace.id, projectId),
    queryFn: ({ pageParam, signal }) => api.trash(workspace.id, projectId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(trash.refetch);
  return trash;
};
