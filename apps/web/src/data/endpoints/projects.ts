// The projects module’s client (D-364): its work items, every issue among them, its projects and their overview.
import {
  ChangedWorkItem,
  ProjectOverview,
  ProjectPage,
  ProjectSnapshot,
  WorkItem,
  WorkItemPage,
  type CreateWorkItemRequest,
  type ProjectQuery,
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
  /** One item of the workspace, by its id. */
  readonly workItem: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<WorkItem>;
  readonly createWorkItem: (workspaceId: string, input: CreateWorkItemRequest) => Promise<WorkItem>;
  readonly updateWorkItem: (
    workspaceId: string,
    itemId: string,
    input: UpdateWorkItemRequest,
  ) => Promise<ChangedWorkItem>;
  readonly deleteWorkItem: (workspaceId: string, itemId: string) => Promise<void>;
  /** Every project in use with its health against `today`, the viewer's own day, and the sidebar's two counts. */
  readonly projectOverview: (
    workspaceId: string,
    today: string,
    signal?: AbortSignal,
  ) => Promise<ProjectOverview>;
  /**
   * Every item of a project in the compact shape its views draw from (D-366): the browser keeps the answer and asks with its
   * `ETag`, so a project that did not change answers `304` and the kept one is used.
   */
  readonly projectSnapshot: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ProjectSnapshot>;
  /** The workspace's projects, newest first, a page from `query.before`; `archived` lists only the archived. */
  readonly projects: (
    workspaceId: string,
    query?: Pick<ProjectQuery, 'archived' | 'before'>,
    signal?: AbortSignal,
  ) => Promise<ProjectPage>;
}

export const createProjectsApi = (http: Http): ProjectsApi => ({
  workItems: (workspaceId, query = {}, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItemPage,
      options({ query: { ...query } }, signal),
    ),
  workItem: (workspaceId, itemId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`,
      WorkItem,
      options({}, signal),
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
      ChangedWorkItem,
      options({ body: input }),
    ),
  deleteWorkItem: (workspaceId, itemId) =>
    http.send('DELETE', `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`, options()),
  projectOverview: (workspaceId, today, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/project-overview`,
      ProjectOverview,
      options({ query: { today } }, signal),
    ),
  projectSnapshot: (workspaceId, projectId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}/items`,
      ProjectSnapshot,
      options({}, signal),
    ),
  projects: (workspaceId, query = {}, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/projects`,
      ProjectPage,
      options(
        {
          query: {
            ...(query.archived === undefined ? {} : { archived: String(query.archived) }),
            before: query.before,
          },
        },
        signal,
      ),
    ),
});
