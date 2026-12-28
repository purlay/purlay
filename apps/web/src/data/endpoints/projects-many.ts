// Many work items in one request (D-511): changed, put in the trash, put back. Each is judged on its own, and `many-items.ts` keeps
// to how many a request takes.
import {
  ChangedWorkItems,
  DeletedWorkItems,
  RestoredWorkItems,
  type ChangeWorkItemsRequest,
  type DeleteWorkItemsRequest,
  type RestoreWorkItemsRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ManyItemsApi {
  readonly changeWorkItems: (
    workspaceId: string,
    input: ChangeWorkItemsRequest,
  ) => Promise<ChangedWorkItems>;
  readonly deleteWorkItems: (
    workspaceId: string,
    input: DeleteWorkItemsRequest,
  ) => Promise<DeletedWorkItems>;
  /** The Undo of `deleteWorkItems`. */
  readonly restoreWorkItems: (
    workspaceId: string,
    input: RestoreWorkItemsRequest,
  ) => Promise<RestoredWorkItems>;
}

export const createManyItemsApi = (http: Http): ManyItemsApi => ({
  changeWorkItems: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items/changes`,
      ChangedWorkItems,
      options({ body: input }),
    ),
  deleteWorkItems: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items/deletions`,
      DeletedWorkItems,
      options({ body: input }),
    ),
  restoreWorkItems: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/trash/restorations`,
      RestoredWorkItems,
      options({ body: input }),
    ),
});
