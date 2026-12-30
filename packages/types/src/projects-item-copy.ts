/**
 * A copy of an item (D-526): made beside it, alone or with what is under it, and its own from then on.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Uuid } from './models';

/**
 * `POST …/work-items/:itemId/duplicate` — makes a copy of the item. `id` is the copy's own, a UUIDv7 the client made, so a request
 * sent again finds what it made. `subItems` says whether what is under the item is copied with it, at most
 * `ITEM_TEMPLATE_ITEMS_UNDER_MAX`. Answered as a use of a template is (`MadeFromItemTemplate`).
 */
export const DuplicateWorkItemRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  subItems: /* @__PURE__ */ Type.Boolean(),
});
export type DuplicateWorkItemRequest = Static<typeof DuplicateWorkItemRequest>;
