/**
 * Many work items in one request: changed, deleted, put back.
 *
 * - **Each item is judged on its own.** What can be done is done, and the answer names every item left out with the reason its own
 *   route would give, in the order asked; the request itself is refused only for what no item of it could pass.
 * - **As if sent one after another.** The outcome is one that single requests could have come to. An item refused is judged again
 *   once others went through, so a stage and its items, or a chain of blockers, finish together whatever their order.
 * - **A value for each item, not one for all**, so an Undo is the same request with the values from before.
 * - **Sent twice, done once.** An item that is as asked already is `unchanged`, asked before its `expectedUpdatedAt` is.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AppErrorBody } from './errors';
import { FromClient, Timestamp, Uuid } from './models';
import { UpdateWorkItemRequest } from './projects';
import { FIELD_ID_TEXT, FieldValueInput } from './projects-fields';

/** The most items one request names: more is `400 VALIDATION_FAILED`, and a client sends the rest in another. */
export const WORK_ITEMS_PER_REQUEST_MAX = 500;

/** How many items one write of the person's budget pays for, each begun: a request of the most and its Undo pass at once. */
export const WORK_ITEMS_PER_WRITE = 25;

/** What a request that names `items` items costs of the person's write budget. */
export const writeCostOfItems = (items: number): number =>
  Math.max(1, Math.ceil(Math.min(items, WORK_ITEMS_PER_REQUEST_MAX) / WORK_ITEMS_PER_WRITE));

/**
 * The largest body of a request of changes, a thousand bytes an item, where every other body is held to a message's: its ids, ten
 * labels and a line of text fit. One past it, of long texts or lists of options, is `413` and is sent in parts.
 */
export const WORK_ITEM_CHANGES_BODY_MAX_BYTES = WORK_ITEMS_PER_REQUEST_MAX * 1_000;

/**
 * What one item is to become, each as the item's own change takes it. Its words, type and project are not changed here, nor is it
 * finished over an open blocker: a reason is given for one item at a time.
 */
export const WorkItemSet = /* @__PURE__ */ FromClient(
  {
    state: UpdateWorkItemRequest.properties.state,
    status: UpdateWorkItemRequest.properties.status,
    priority: UpdateWorkItemRequest.properties.priority,
    assigneeId: UpdateWorkItemRequest.properties.assigneeId,
    startsOn: UpdateWorkItemRequest.properties.startsOn,
    dueOn: UpdateWorkItemRequest.properties.dueOn,
    estimateMinutes: UpdateWorkItemRequest.properties.estimateMinutes,
    labelIds: UpdateWorkItemRequest.properties.labelIds,
    /** One field's value. The server holds it to one: the client generator's vocabulary has no `maxProperties` (D-431). */
    fieldValues: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Record(
        /* @__PURE__ */ Type.String({ pattern: `^${FIELD_ID_TEXT}$` }),
        FieldValueInput,
        {
          additionalProperties: false,
          minProperties: 1,
          description: 'One field; more is 400 VALIDATION_FAILED on changes.',
        },
      ),
    ),
    parentId: UpdateWorkItemRequest.properties.parentId,
    /** Read against the items as those before it in the request leave them, so an Undo puts siblings back one after another. */
    after: UpdateWorkItemRequest.properties.after,
  },
  { minProperties: 1 },
);
export type WorkItemSet = Static<typeof WorkItemSet>;

/** `POST /api/workspaces/:workspaceId/work-items/changes` — each item once, else `400` on `changes`. */
export const ChangeWorkItemsRequest = /* @__PURE__ */ FromClient({
  changes: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({
      itemId: Uuid,
      /** As the single change's: an item changed since is refused alone, unless it is as asked already. */
      expectedUpdatedAt: UpdateWorkItemRequest.properties.expectedUpdatedAt,
      set: WorkItemSet,
    }),
    { minItems: 1, maxItems: WORK_ITEMS_PER_REQUEST_MAX },
  ),
});
export type ChangeWorkItemsRequest = Static<typeof ChangeWorkItemsRequest>;

/** An item left out, and why: the refusal its own route gives. */
const RefusedItem = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  outcome: /* @__PURE__ */ Type.Literal('refused'),
  error: AppErrorBody,
});

/** An item as asked: `changed` by this request, or `unchanged`, being so already. */
const AsAsked = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('changed'),
  /* @__PURE__ */ Type.Literal('unchanged'),
]);

/** What became of each item, in the order asked. */
export const ChangedWorkItems = /* @__PURE__ */ Type.Object({
  results: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Object({
        itemId: Uuid,
        outcome: AsAsked,
        /** The item's own now: what its Undo names as `expectedUpdatedAt`. */
        updatedAt: Timestamp,
      }),
      RefusedItem,
    ]),
  ),
});
export type ChangedWorkItems = Static<typeof ChangedWorkItems>;

/** `POST /api/workspaces/:workspaceId/work-items/deletions` — each item once, else `400` on `itemIds`. */
export const DeleteWorkItemsRequest = /* @__PURE__ */ FromClient({
  itemIds: /* @__PURE__ */ Type.Array(Uuid, {
    minItems: 1,
    maxItems: WORK_ITEMS_PER_REQUEST_MAX,
    uniqueItems: true,
  }),
});
export type DeleteWorkItemsRequest = Static<typeof DeleteWorkItemsRequest>;

/**
 * What became of each item, in the order asked. Each item deleted is a deletion of its own, with the items under it, as a single
 * delete makes one: put back alone or with the others. An item asked for that went with one above it names that one's deletion.
 */
export const DeletedWorkItems = /* @__PURE__ */ Type.Object({
  results: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Object({
        itemId: Uuid,
        /** `unchanged`: the caller had deleted it already. */
        outcome: AsAsked,
        deletionId: Uuid,
        /** The items that went with it, those under it; none for one that went with another. */
        subItems: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
      }),
      RefusedItem,
    ]),
  ),
});
export type DeletedWorkItems = Static<typeof DeletedWorkItems>;

/**
 * `POST /api/workspaces/:workspaceId/trash/restorations` — deletions put back, each by the item it was asked for and its id, once,
 * else `400` on `deletions`: the Undo of a delete of many.
 */
export const RestoreWorkItemsRequest = /* @__PURE__ */ FromClient({
  deletions: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({ itemId: Uuid, deletionId: Uuid }),
    { minItems: 1, maxItems: WORK_ITEMS_PER_REQUEST_MAX },
  ),
});
export type RestoreWorkItemsRequest = Static<typeof RestoreWorkItemsRequest>;

/** What became of each deletion, in the order asked; what a single restore says of the one it put back. */
export const RestoredWorkItems = /* @__PURE__ */ Type.Object({
  results: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Object({
        itemId: Uuid,
        /** `unchanged`: the item is in use already. */
        outcome: AsAsked,
        updatedAt: Timestamp,
        /** The items put back, the item itself among them; none for one in use already. */
        restored: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
        movedToTop: /* @__PURE__ */ Type.Boolean(),
        linksDropped: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
      }),
      RefusedItem,
    ]),
  ),
});
export type RestoredWorkItems = Static<typeof RestoredWorkItems>;
