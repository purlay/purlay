// The list over every project (D-550) and the workspace's own saved views over it (D-547).
import {
  WorkItemPage,
  WorkspaceView,
  WorkspaceViews,
  type AllItemsQuery,
  type CreateWorkspaceViewRequest,
  type ReorderSavedViewsRequest,
  type UpdateWorkspaceViewRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface AllItemsApi {
  /** The items of every project and of none, filtered and ordered by the server, a page after `query.after`. */
  readonly allItems: (
    workspaceId: string,
    query: Pick<AllItemsQuery, 'filter' | 'only' | 'sort' | 'after' | 'limit'>,
    signal?: AbortSignal,
  ) => Promise<WorkItemPage>;
  /** The shared views in their order, then the caller's own. */
  readonly workspaceViews: (workspaceId: string, signal?: AbortSignal) => Promise<WorkspaceViews>;
  readonly createWorkspaceView: (
    workspaceId: string,
    input: CreateWorkspaceViewRequest,
  ) => Promise<WorkspaceView>;
  /** `409 SAVED_VIEW_CHANGED` where `expectedUpdatedAt` is no longer the view's. */
  readonly updateWorkspaceView: (
    workspaceId: string,
    viewId: string,
    input: UpdateWorkspaceViewRequest,
  ) => Promise<WorkspaceView>;
  /** `409 SAVED_VIEW_CHANGED` where the order does not name every view of its part. */
  readonly reorderWorkspaceViews: (
    workspaceId: string,
    input: ReorderSavedViewsRequest,
  ) => Promise<WorkspaceViews>;
  readonly shareWorkspaceView: (
    workspaceId: string,
    viewId: string,
    shared: boolean,
  ) => Promise<WorkspaceViews>;
  readonly deleteWorkspaceView: (workspaceId: string, viewId: string) => Promise<void>;
}

export const createAllItemsApi = (http: Http): AllItemsApi => {
  const viewsOf = (workspaceId: string): string => `/api/workspaces/${at(workspaceId)}/item-views`;
  const viewOf = (workspaceId: string, viewId: string): string =>
    `${viewsOf(workspaceId)}/${at(viewId)}`;
  return {
    allItems: (workspaceId, query, signal) =>
      http.request(
        'GET',
        `/api/workspaces/${at(workspaceId)}/all-items`,
        WorkItemPage,
        options({ query }, signal),
      ),
    workspaceViews: (workspaceId, signal) =>
      http.request('GET', viewsOf(workspaceId), WorkspaceViews, options({}, signal)),
    createWorkspaceView: (workspaceId, input) =>
      http.request('POST', viewsOf(workspaceId), WorkspaceView, options({ body: input })),
    updateWorkspaceView: (workspaceId, viewId, input) =>
      http.request('PATCH', viewOf(workspaceId, viewId), WorkspaceView, options({ body: input })),
    reorderWorkspaceViews: (workspaceId, input) =>
      http.request(
        'PUT',
        `${viewsOf(workspaceId)}/order`,
        WorkspaceViews,
        options({ body: input }),
      ),
    shareWorkspaceView: (workspaceId, viewId, shared) =>
      http.request(
        shared ? 'PUT' : 'DELETE',
        `${viewOf(workspaceId, viewId)}/shared`,
        WorkspaceViews,
      ),
    deleteWorkspaceView: (workspaceId, viewId) => http.send('DELETE', viewOf(workspaceId, viewId)),
  };
};
