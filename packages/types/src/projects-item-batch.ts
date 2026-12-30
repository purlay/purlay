/**
 * Several new items in one request (D-535): the lines of a list pasted where one item is named. All of them are made, or none.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Uuid } from './models';
import { CreateWorkItemRequest, WorkItem } from './projects';

/** The most items one request makes. A longer list is an import's. */
export const WORK_ITEMS_MADE_PER_REQUEST_MAX = 100;

/**
 * The largest body of such a request, two thousand bytes an item: a title of the longest in any script, its ids and its settings fit.
 * Items given long descriptions may pass it (`413`), and are sent in parts.
 */
export const WORK_ITEM_BATCH_BODY_MAX_BYTES = WORK_ITEMS_MADE_PER_REQUEST_MAX * 2_000;

/**
 * `POST /api/workspaces/:workspaceId/work-items/batch` — each item as a make of it alone takes it, under an id the client made, all
 * of one project (or of none) and under one parent (or at the top). What refuses one refuses all, and what is an item's own fault
 * names it: `items/3/title` is the fourth.
 *
 * The same request again, by the same person, is answered with the items it made that are still in use (`200`).
 */
export const CreateWorkItemsRequest = /* @__PURE__ */ FromClient({
  items: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({ ...CreateWorkItemRequest.properties, id: Uuid }),
    { minItems: 1, maxItems: WORK_ITEMS_MADE_PER_REQUEST_MAX },
  ),
});
export type CreateWorkItemsRequest = Static<typeof CreateWorkItemsRequest>;

/** The items made, in the order given. */
export const CreatedWorkItems = /* @__PURE__ */ Type.Object({
  items: /* @__PURE__ */ Type.Array(WorkItem),
});
export type CreatedWorkItems = Static<typeof CreatedWorkItems>;
