/**
 * The items of a project that repeat, over HTTP (D-521): `…/projects/:projectId/item-repeats`. How often one repeats and on which
 * days is `projects-item-repeats.ts`'; what one makes is held in the form of an item template (`projects-item-templates.ts`), as a
 * copy of its own.
 *
 * **What a client must bear from the first day:** a `rule` whose `unit` it does not know, and a `refusal.reason` it has no words
 * for. More of both will come; the first says only that the item repeats, the second only that it could not be made.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp, Uuid } from './models';
import { LabelledWorkItem } from './projects';
import { ItemRepeatRule } from './projects-item-repeats';
import { ItemTemplateDefinition, ItemTemplateLeft } from './projects-item-templates';

/** The most repeats a project has: a list somebody reads. */
export const ITEM_REPEATS_PER_PROJECT_MAX = 50;
/** The most a workspace has in all: what the days that come may ask of the server. */
export const ITEM_REPEATS_PER_WORKSPACE_MAX = 500;

const Day = /* @__PURE__ */ Type.String({ format: 'date' });
const DayOrNone = /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]);

/** Where a repeat stands, for its list and for the item it made. */
const Standing = {
  rule: ItemRepeatRule,
  /** The next day it is made on; `null` while it is paused, which gives it one anew as it goes on, and once it has ended. */
  nextOn: DayOrNone,
  pausedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  /** Who set it; one who has left or was erased is still named, by id. */
  setBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
};

/** A repeat as the list says it. */
export const ItemRepeatSummary = /* @__PURE__ */ Type.Object({
  id: Uuid,
  /** The title of the item it makes. */
  title: /* @__PURE__ */ Type.String(),
  /** Whom that item is given to; `null` for nobody, and once they may be given none here, as when they have left. */
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** Whether that item holds others, as an epic does. */
  contains: /* @__PURE__ */ Type.Boolean(),
  /** How many items it makes under the item itself. */
  itemsUnder: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  /** The item it is made under now; `null` at the top of the project. */
  parentId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** It was set under an item that is done, in the trash, gone, elsewhere or too deep now, so it is made at the top. */
  parentLeft: /* @__PURE__ */ Type.Boolean(),
  ...Standing,
  /** The day its rhythm is counted from. */
  startsOn: Day,
  /** The last day it may fall on; `null` when it goes on. */
  endsOn: DayOrNone,
  /** Why it was not made the last time it was tried, if it was not: a word, more of which will come. It is tried again. */
  refusal: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Object({ at: Timestamp, reason: /* @__PURE__ */ Type.String() }),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** What it names that the project no longer has, as a template's. */
  left: /* @__PURE__ */ Type.Array(ItemTemplateLeft),
  createdAt: Timestamp,
  /** Moved by people alone, never by the days that come. */
  updatedAt: Timestamp,
});
export type ItemRepeatSummary = Static<typeof ItemRepeatSummary>;

/** `GET …/item-repeats` — the project's repeats, the oldest first, the paused and the ended among them. */
export const ItemRepeats = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  repeats: /* @__PURE__ */ Type.Array(ItemRepeatSummary),
});
export type ItemRepeats = Static<typeof ItemRepeats>;

/** One repeat whole, what it makes as the project stands now. */
export const ItemRepeat = /* @__PURE__ */ Type.Object({
  ...ItemRepeatSummary.properties,
  /** The last day it was made on, the day it was set among them: what another rhythm, or its going on, comes after. */
  madeOn: DayOrNone,
  definition: ItemTemplateDefinition,
});
export type ItemRepeat = Static<typeof ItemRepeat>;

/**
 * `POST …/item-repeats` — an item of the project repeats from today on, today in the workspace's zone: that item is the first one,
 * and what it is now, with what is under it, is what is made again, under the same parent. `id` is a UUIDv7 the client made, so a
 * request sent again finds it.
 */
export const CreateItemRepeatRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  fromItemId: Uuid,
  rule: ItemRepeatRule,
  /** The last day it may fall on, one on which or before which it comes again; none when left out or `null`. */
  endsOn: /* @__PURE__ */ Type.Optional(DayOrNone),
});
export type CreateItemRepeatRequest = Static<typeof CreateItemRepeatRequest>;

/**
 * `PATCH …/item-repeats/:repeatId` — another rhythm, another last day, something else to make, a pause or its end, or several.
 * `expectedUpdatedAt` is the repeat as it was read: one changed since is `409 ITEM_REPEAT_CHANGED`, nothing written.
 */
export const UpdateItemRepeatRequest = /* @__PURE__ */ FromClient({
  expectedUpdatedAt: Timestamp,
  /** Another rhythm is counted from today, and falls first on a day it was not made on yet. */
  rule: /* @__PURE__ */ Type.Optional(ItemRepeatRule),
  /** `null` for no last day. */
  endsOn: /* @__PURE__ */ Type.Optional(DayOrNone),
  definition: /* @__PURE__ */ Type.Optional(ItemTemplateDefinition),
  /** An item of the project to read it from, and whose parent it is made under from now on. Not beside `definition`. */
  fromItemId: /* @__PURE__ */ Type.Optional(Uuid),
  /** What falls while it is paused is not made. */
  paused: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
});
export type UpdateItemRepeatRequest = Static<typeof UpdateItemRepeatRequest>;

/** The repeat an item belongs to, and the day it was made for. */
export const RepeatOfItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  /** The project the repeat is in, which an item may have been moved out of. */
  projectId: Uuid,
  occursOn: Day,
  ...Standing,
});
export type RepeatOfItem = Static<typeof RepeatOfItem>;

/**
 * `GET /api/workspaces/:workspaceId/work-items/:itemId` — the item with its labels and values, and the repeat it belongs to. No
 * `repeat` where it belongs to none, for a guest, whom repeats are not shown, and where a later release wrote it.
 */
export const WorkItemRead = /* @__PURE__ */ Type.Object({
  ...LabelledWorkItem.properties,
  repeat: /* @__PURE__ */ Type.Optional(RepeatOfItem),
  /** A repeat made it on its day and nobody did, whoever `createdBy` gives it to (D-521); absent otherwise, and for a guest. */
  madeByRepeat: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Literal(true)),
});
export type WorkItemRead = Static<typeof WorkItemRead>;

/** What the trail says was done to a repeat (`project.item_repeats_changed`). */
export const ITEM_REPEAT_ACTS = ['made', 'changed', 'paused', 'resumed', 'deleted'] as const;
export type ItemRepeatAct = (typeof ITEM_REPEAT_ACTS)[number];
