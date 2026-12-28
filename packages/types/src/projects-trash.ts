/**
 * The trash of work items (D-508): a deleted item, with its sub-items, comments, links and everything else that hangs off it, is
 * kept for `TRASH_KEPT_DAYS` days and can be put back.
 *
 * - **One deletion, one line.** What a delete took is put back or deleted for good together, by the deletion's id; a sub-item
 *   that was deleted on its own before is a deletion of its own.
 * - **Every member sees a project's trash**, a guest does not. Who deleted it, the project's lead, or an owner or an admin puts
 *   it back; only the lead, an owner or an admin deletes it for good.
 * - **It counts towards nothing**: no list, count, search or workspace export holds an item in the trash, nor does a limit, so a restore
 *   that would pass one is refused in words. It has a ceiling of its own, `TRASH_ITEMS_MAX`.
 */
import { Type, type Static } from '@sinclair/typebox';
import { PAGE_LIMIT } from './api';
import { FromClient, Timestamp, Uuid } from './models';
import { WorkItem } from './projects';

/** How long an item stays in the trash, the same for every workspace, before it is deleted for good. */
export const TRASH_KEPT_DAYS = 30;

/**
 * The most items the trash of one project holds, as many as the project itself, and so that of the items in no project: `409
 * TRASH_LIMIT` for a delete past it. Nothing is deleted for good before its days to make room.
 */
export const TRASH_ITEMS_MAX = 5_000;

/** `DELETE /api/workspaces/:workspaceId/work-items/:itemId` — the item is in the trash, under this deletion. */
export const DeletedWorkItem = /* @__PURE__ */ Type.Object({
  deletionId: Uuid,
  /** The items that went with it, those under it; it is not counted itself. */
  subItems: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
});
export type DeletedWorkItem = Static<typeof DeletedWorkItem>;

/** One deletion of a trash: the item that was deleted, and how many went with it. */
export const TrashEntry = /* @__PURE__ */ Type.Object({
  deletionId: Uuid,
  itemId: Uuid,
  /** The item's number in its project, which it keeps, so its key is the one it had; none in no project. */
  number: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.Integer(), /* @__PURE__ */ Type.Null()]),
  typeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  title: /* @__PURE__ */ Type.String(),
  /** The items that went with it, those under it; it is not counted itself. */
  subItems: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  deletedAt: Timestamp,
  /** Who deleted it; none when their account is gone. */
  deletedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** When it is deleted for good, unless it is put back or deleted for good before. */
  purgeAt: Timestamp,
  /** Whether the caller may put it back, and delete it for good. In an archived project nobody may. */
  mayRestore: /* @__PURE__ */ Type.Boolean(),
  mayPurge: /* @__PURE__ */ Type.Boolean(),
});
export type TrashEntry = Static<typeof TrashEntry>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/trash`, and `GET /api/workspaces/:workspaceId/trash` for the items in no
 * project — the last deleted first; `nextCursor` is the next page's `before`. `items` is how many items the whole trash holds,
 * those under a deleted one among them: what emptying it deletes, and what `TRASH_ITEMS_MAX` counts.
 */
export const TrashPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(TrashEntry),
  items: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  nextCursor: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type TrashPage = Static<typeof TrashPage>;

export const TrashQuery = /* @__PURE__ */ FromClient({
  before: /* @__PURE__ */ Type.Optional(Uuid),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({
      minimum: 1,
      maximum: PAGE_LIMIT.max,
      default: PAGE_LIMIT.default,
    }),
  ),
});
export type TrashQuery = Static<typeof TrashQuery>;

/** `GET /api/workspaces/:workspaceId/work-items/:itemId/trash` — the deletion that holds an item, and the project it is in. */
export const TrashedItem = /* @__PURE__ */ Type.Object({
  projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  entry: TrashEntry,
});
export type TrashedItem = Static<typeof TrashedItem>;

/**
 * `DELETE /api/workspaces/:workspaceId/projects/:projectId/trash`, and `DELETE /api/workspaces/:workspaceId/trash` for the items
 * in no project — deletes for good all that is there, up to the newest deletion the person saw (`through`): what somebody
 * deletes while they are being asked stays.
 */
export const EmptyTrashQuery = /* @__PURE__ */ FromClient({ through: Uuid });
export type EmptyTrashQuery = Static<typeof EmptyTrashQuery>;

/** How many items went for good; none where the trash was empty already. */
export const EmptiedTrash = /* @__PURE__ */ Type.Object({
  items: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
});
export type EmptiedTrash = Static<typeof EmptiedTrash>;

/** `POST /api/workspaces/:workspaceId/trash/:deletionId/restore` — what a restore put back, and what it could not. */
export const RestoredWorkItem = /* @__PURE__ */ Type.Object({
  item: WorkItem,
  /** The items put back, the item itself among them. */
  restored: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
  /** It sat under an item that is gone, done, in another project or too deep to take it, and is at the top of its project now. */
  movedToTop: /* @__PURE__ */ Type.Boolean(),
  /** Its links to items that wait on each other in a circle with them now, made while it was away: removed. */
  linksDropped: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
});
export type RestoredWorkItem = Static<typeof RestoredWorkItem>;
