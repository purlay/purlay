/** The person's assigned work as it is read (D-386), for its screen and for an Undo pressed once the screen is gone (D-530). */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { MY_WORK_PAGE_SIZE, readMyWork, type MyWorkData } from './model';

/** The read: the open work, and whether the person was ever given any (an empty list is then all done, not a first use). */
export interface MyWorkRead extends MyWorkData {
  readonly hadWork: boolean;
}

export const myWorkRead = (
  api: Pick<ProjectsApi, 'myWork'>,
  workspaceId: string,
): {
  readonly queryKey: ReturnType<typeof keys.myWork>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<MyWorkRead>;
} => ({
  queryKey: keys.myWork(workspaceId),
  queryFn: async ({ signal }): Promise<MyWorkRead> => {
    const data = await readMyWork((after) =>
      api.myWork(
        workspaceId,
        { state: 'open', limit: MY_WORK_PAGE_SIZE, ...(after === undefined ? {} : { after }) },
        signal,
      ),
    );
    if (data.items.length > 0) return { ...data, hadWork: true };
    const any = await api.myWork(workspaceId, { limit: 1 }, signal);
    return { ...data, hadWork: any.data.length > 0 };
  },
});

/**
 * The person's work for an Undo, which may be pressed long after they left the screen (D-530): as it is held, or read again
 * where the cache has let go of it. Fails where it cannot be read.
 */
export const useMyWorkNow = (): (() => Promise<MyWorkRead>) => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return useCallback(async () => {
    const read = myWorkRead(api, workspace.id);
    return client.getQueryData<MyWorkRead>(read.queryKey) ?? (await client.query(read));
  }, [api, client, workspace.id]);
};
