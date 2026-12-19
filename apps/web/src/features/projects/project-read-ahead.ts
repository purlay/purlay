/**
 * A project's screen's own reads asked for ahead of it: its detail, its snapshot and its saved views. The sidebar asks when the
 * person reaches for a project; the project's route asks as it is matched, while the screen's code is still on its way, so the
 * screen draws what is read rather than a waiting shape that guesses it (a project with saved views has no hint line under its
 * views bar, an empty project a shorter meta line: D-447). A fresh answer in the cache is not asked for again.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';
import { projectSnapshotQuery } from './project-store';
import { projectQuery } from './project-work';
import { projectViewsQuery } from './views/saved-views-query';

export const useProjectReadAhead = (): ((projectId: string) => void) => {
  const client = useQueryClient();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useCallback(
    (projectId: string): void => {
      // A read ahead that fails is the screen's to say, when it is opened and asks again.
      client.query(projectQuery(api, workspace.id, projectId)).catch(() => undefined);
      client.query(projectSnapshotQuery(api, workspace.id, projectId)).catch(() => undefined);
      // Its views too: a project opened with no view asked for waits on them for its default.
      client.query(projectViewsQuery(client, api, workspace.id, projectId)).catch(() => undefined);
    },
    [client, api, workspace.id],
  );
};
