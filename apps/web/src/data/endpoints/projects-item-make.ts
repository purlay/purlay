// Making an item: a new one, several at once (D-535), and a copy of one (D-526).
import {
  CreatedWorkItems,
  MadeFromItemTemplate,
  WorkItem,
  type CreateWorkItemRequest,
  type CreateWorkItemsRequest,
  type DuplicateWorkItemRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ItemMakeApi {
  readonly createWorkItem: (workspaceId: string, input: CreateWorkItemRequest) => Promise<WorkItem>;
  /** Makes them all or none; the same ids again answer what they made. */
  readonly createWorkItems: (
    workspaceId: string,
    input: CreateWorkItemsRequest,
  ) => Promise<CreatedWorkItems>;
  /** Makes a copy of an item right after it, with what is under it where asked; the same id again answers what it made. */
  readonly duplicateWorkItem: (
    workspaceId: string,
    itemId: string,
    input: DuplicateWorkItemRequest,
  ) => Promise<MadeFromItemTemplate>;
}

export const createItemMakeApi = (http: Http): ItemMakeApi => ({
  createWorkItem: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItem,
      options({ body: input }),
    ),
  createWorkItems: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items/batch`,
      CreatedWorkItems,
      options({ body: input }),
    ),
  duplicateWorkItem: (workspaceId, itemId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}/duplicate`,
      MadeFromItemTemplate,
      options({ body: input }),
    ),
});
