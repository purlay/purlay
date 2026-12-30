/**
 * My work's personal sections (D-386, plan G4, the owner's choice MW1 of 2026-12-08): a person places an item assigned to them
 * in Do today, Do next week or Do later, as Asana's My tasks has it, and orders each section by hand. An item with no
 * placement is unplaced: the screen's To plan, where every new assignment lands. Nothing moves by itself.
 *
 * - **A second "when", private.** A placement says when the person plans to do the item. It is theirs alone: nobody else reads
 *   or writes it, an admin included, and it never changes the item's due date, which stays the item's, one for everybody.
 * - **Overdue and Today are not sections.** They are the due date read by the workspace's day (D-375, MW3), drawn on the row;
 *   a section is never derived from a date.
 * - **Only work that is still theirs.** A placement is of an item assigned to them now, that they can see, outside an archived
 *   project; given to somebody else, or left by its person, the item's placement goes. A guest let into projects places their
 *   own work too: a placement changes no item.
 */
import { Type, type Static } from '@sinclair/typebox';
import { PAGE_LIMIT } from './api';
import { FromClient, Timestamp, Uuid } from './models';
import { WorkItemPage, WorkItemQuery, WorkItemState } from './projects';
import { RANK_PATTERN } from './projects-rank';

/** The sections a person places their work in, in the screen's order. */
export const MY_WORK_SECTIONS = ['today', 'next_week', 'later'] as const;
export type MyWorkSection = (typeof MY_WORK_SECTIONS)[number];

/** The most items one bulk placement names: more is `400 VALIDATION_FAILED`, so one write never buys unbounded work. */
export const MY_WORK_PLACEMENTS_PER_REQUEST_MAX = 100;

export const MyWorkSectionKey = /* @__PURE__ */ Type.Union(
  MY_WORK_SECTIONS.map((section) => /* @__PURE__ */ Type.Literal(section)),
);

/** Where the person put an item: its section, and its place there (a rank key, ordered byte by byte, `projects-rank.ts`). */
export const MyWorkPlacement = /* @__PURE__ */ Type.Object({
  section: MyWorkSectionKey,
  rank: /* @__PURE__ */ Type.String({ pattern: RANK_PATTERN.source }),
  updatedAt: Timestamp,
});
export type MyWorkPlacement = Static<typeof MyWorkPlacement>;

/**
 * `GET /api/workspaces/:workspaceId/my-work` — the caller's own work: the items assigned to them, outside archived projects,
 * that are work (no container); in due order, keyset as `GET work-items?order=due` pages, `nextCursor` the next page's `after`.
 * `placements` names every item of the page: its placement, or `null` when unplaced.
 */
export const MyWorkPage = /* @__PURE__ */ Type.Object({
  ...WorkItemPage.properties,
  placements: /* @__PURE__ */ Type.Record(
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Union([MyWorkPlacement, /* @__PURE__ */ Type.Null()]),
  ),
});
export type MyWorkPage = Static<typeof MyWorkPage>;

/**
 * The list's filters: only open or only done work, done since an instant (`completed_from`, included: Done lately, plan
 * G4.4), and the page. Whose work it is is never asked: the caller's.
 */
export const MyWorkQuery = /* @__PURE__ */ FromClient({
  state: /* @__PURE__ */ Type.Optional(WorkItemState),
  completed_from: WorkItemQuery.properties.completed_from,
  after: WorkItemQuery.properties.after,
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({
      minimum: 1,
      maximum: PAGE_LIMIT.max,
      default: PAGE_LIMIT.default,
    }),
  ),
});
export type MyWorkQuery = Static<typeof MyWorkQuery>;

/** The lists beside the caller's assigned work (D-532): the items they made, and the items they follow. */
export const MY_WORK_LISTS = ['made', 'following'] as const;
export type MyWorkList = (typeof MY_WORK_LISTS)[number];

/**
 * `GET /api/workspaces/:workspaceId/my-work/items` — the items the caller made, or follows, whoever they are assigned to
 * (D-532): work alone, outside archived projects and the trash, newest made first; `before` is the last page's `nextCursor`. The
 * answer is a `WorkItemPage`. Whose list it is is never asked: the caller's.
 */
export const MyWorkItemsQuery = /* @__PURE__ */ FromClient({
  list: /* @__PURE__ */ Type.Union(MY_WORK_LISTS.map((list) => /* @__PURE__ */ Type.Literal(list))),
  state: /* @__PURE__ */ Type.Optional(WorkItemState),
  before: WorkItemQuery.properties.before,
  limit: MyWorkQuery.properties.limit,
});
export type MyWorkItemsQuery = Static<typeof MyWorkItemsQuery>;

/**
 * `PUT /api/workspaces/:workspaceId/my-work/placements/:itemId` — places the item in a section. With neither `after` nor
 * `before` it goes last, or stays where it is when it is in that section already, so the same request again changes nothing;
 * `after: null` puts it first; `after` an id puts it right after that item, `before` an id right before it, which must be in
 * the same section. One of the two at most.
 */
export const PlaceMyWorkRequest = /* @__PURE__ */ FromClient({
  section: MyWorkSectionKey,
  after: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  ),
  before: /* @__PURE__ */ Type.Optional(Uuid),
});
export type PlaceMyWorkRequest = Static<typeof PlaceMyWorkRequest>;

/** One item's placement as a write answers it. */
export const PlacedMyWork = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  placement: /* @__PURE__ */ Type.Union([MyWorkPlacement, /* @__PURE__ */ Type.Null()]),
});
export type PlacedMyWork = Static<typeof PlacedMyWork>;

/**
 * `PUT /api/workspaces/:workspaceId/my-work/placements` — several items at once, in the order given: each goes last of its
 * section (or stays where it is when it is there already); `section: null` unplaces it. All or nothing: one item that is not
 * the caller's refuses the request. Each item once, at most `MY_WORK_PLACEMENTS_PER_REQUEST_MAX`.
 */
export const PlaceMyWorkBulkRequest = /* @__PURE__ */ FromClient({
  placements: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({
      itemId: Uuid,
      section: /* @__PURE__ */ Type.Union([MyWorkSectionKey, /* @__PURE__ */ Type.Null()]),
    }),
    { minItems: 1, maxItems: MY_WORK_PLACEMENTS_PER_REQUEST_MAX },
  ),
});
export type PlaceMyWorkBulkRequest = Static<typeof PlaceMyWorkBulkRequest>;

/** The bulk write's answer: every item it named, in the order given, with its placement as it is now. */
export const PlacedMyWorkBulk = /* @__PURE__ */ Type.Object({
  placements: /* @__PURE__ */ Type.Array(PlacedMyWork),
});
export type PlacedMyWorkBulk = Static<typeof PlacedMyWorkBulk>;
