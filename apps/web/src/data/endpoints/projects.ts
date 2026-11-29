// The projects module’s client: the two endpoints `module:new` made (`packages/types/src/endpoints.ts`).
import { ProjectsItem, ProjectsItemList, type CreateProjectsItemRequest } from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ProjectsApi {
  /** The workspace’s rows, newest first. */
  readonly listProjects: (workspaceId: string, signal?: AbortSignal) => Promise<ProjectsItem[]>;
  readonly createProjectsItem: (
    workspaceId: string,
    input: CreateProjectsItemRequest,
  ) => Promise<ProjectsItem>;
}

export const createProjectsApi = (http: Http): ProjectsApi => ({
  listProjects: (workspaceId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/projects`,
      ProjectsItemList,
      options({}, signal),
    ),
  createProjectsItem: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/projects`,
      ProjectsItem,
      options({ body: input }),
    ),
});
