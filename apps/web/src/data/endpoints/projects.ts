// The projects module’s client (D-364): its work items, every issue among them.
import {
  WorkItem,
  WorkItemPage,
  type CreateWorkItemRequest,
  type UpdateWorkItemRequest,
  type WorkItemQuery,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ProjectsApi {
  /** The workspace’s work items, newest first, a page from `query.before`. */
  readonly workItems: (
    workspaceId: string,
    query?: Pick<WorkItemQuery, 'project' | 'state' | 'before'>,
    signal?: AbortSignal,
  ) => Promise<WorkItemPage>;
  readonly createWorkItem: (workspaceId: string, input: CreateWorkItemRequest) => Promise<WorkItem>;
  readonly updateWorkItem: (
    workspaceId: string,
    itemId: string,
    input: UpdateWorkItemRequest,
  ) => Promise<WorkItem>;
  readonly deleteWorkItem: (workspaceId: string, itemId: string) => Promise<void>;
}

export const createProjectsApi = (http: Http): ProjectsApi => ({
  workItems: (workspaceId, query = {}, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItemPage,
      options({ query: { ...query } }, signal),
    ),
  createWorkItem: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItem,
      options({ body: input }),
    ),
  updateWorkItem: (workspaceId, itemId, input) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`,
      WorkItem,
      options({ body: input }),
    ),
  deleteWorkItem: (workspaceId, itemId) =>
    http.send('DELETE', `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`, options()),
});
