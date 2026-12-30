// My work of the projects module (D-386, D-532): the caller's assigned work and where they placed it, what they made, what they follow.
import {
  MyWorkPage,
  PlacedMyWork,
  PlacedMyWorkBulk,
  WorkItemPage,
  type MyWorkItemsQuery,
  type MyWorkQuery,
  type PlaceMyWorkBulkRequest,
  type PlaceMyWorkRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface MyWorkApi {
  /**
   * The caller's own work in due order, a page after `query.after`, with each item's placement or `null` (D-386); with
   * `completed_from`, only the work done since that instant (Done lately, D-413).
   */
  readonly myWork: (
    workspaceId: string,
    query: Pick<MyWorkQuery, 'state' | 'completed_from' | 'after' | 'limit'>,
    signal?: AbortSignal,
  ) => Promise<MyWorkPage>;
  /** The items the caller made, or follows, whoever has them (D-532), a page after `query.before`. */
  readonly myWorkItems: (
    workspaceId: string,
    query: MyWorkItemsQuery,
    signal?: AbortSignal,
  ) => Promise<WorkItemPage>;
  /** Places one of the caller's items in a section: last, or beside the neighbour named. */
  readonly placeMyWorkItem: (
    workspaceId: string,
    itemId: string,
    input: PlaceMyWorkRequest,
  ) => Promise<PlacedMyWork>;
  /**
   * Places or unplaces several of the caller's items at once, in the order given, each last of its section (`null`: To plan);
   * all or nothing, at most `MY_WORK_PLACEMENTS_PER_REQUEST_MAX`.
   */
  readonly placeMyWorkItems: (
    workspaceId: string,
    input: PlaceMyWorkBulkRequest,
  ) => Promise<PlacedMyWorkBulk>;
  /** Takes the item back to To plan: unplaced, whether it was placed or not. */
  readonly unplaceMyWorkItem: (workspaceId: string, itemId: string) => Promise<void>;
}

export const createMyWorkApi = (http: Http): MyWorkApi => ({
  myWork: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/my-work`,
      MyWorkPage,
      options({ query }, signal),
    ),
  myWorkItems: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/my-work/items`,
      WorkItemPage,
      options({ query }, signal),
    ),
  placeMyWorkItem: (workspaceId, itemId, input) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/my-work/placements/${at(itemId)}`,
      PlacedMyWork,
      options({ body: input }),
    ),
  placeMyWorkItems: (workspaceId, input) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/my-work/placements`,
      PlacedMyWorkBulk,
      options({ body: input }),
    ),
  unplaceMyWorkItem: (workspaceId, itemId) =>
    http.send(
      'DELETE',
      `/api/workspaces/${at(workspaceId)}/my-work/placements/${at(itemId)}`,
      options(),
    ),
});
