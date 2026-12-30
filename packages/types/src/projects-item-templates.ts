/**
 * A project's item templates (D-516): an item kept under a name with its words, its settings and what is under it, to make items
 * from. A template belongs to one project, whose types, statuses, labels and fields it names by id: a renamed status stays the
 * same one, and one deleted since is left out when the template is used, and said.
 *
 * - **A copy, never a link:** changing a template changes no item made from it.
 * - **The definition is versioned** (`v`), held to this contract on every write and at most
 *   `ITEM_TEMPLATE_DEFINITION_MAX_BYTES` of compact JSON, so a later version can be read beside this one.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp, Uuid } from './models';
import {
  ESTIMATE_MAX_MINUTES,
  FieldIdKey,
  ItemBody,
  ItemTitle,
  LABELS_PER_ITEM_MAX,
  WORK_ITEM_DEPTH_MAX,
  WorkItem,
  WorkItemBodyFormat,
  WorkItemPriority,
} from './projects';
import { FieldValue, FIELDS_PER_PROJECT_MAX } from './projects-fields';
import { daysBetween } from './projects-health';

/** The most items a template makes under its own: one use of it is one transaction. */
export const ITEM_TEMPLATE_ITEMS_UNDER_MAX = 50;
/**
 * The largest definition, in octets of its compact JSON (`itemTemplateDefinitionBytes`). A request's body is held to 64 KiB at the
 * edge, so whatever is stored can be sent back with its name and its guard beside it.
 */
export const ITEM_TEMPLATE_DEFINITION_MAX_BYTES = 57_344;
/** The furthest day a template names, counted from the day it is used: a hundred years, so no date ends past the calendar's. */
export const ITEM_TEMPLATE_DAYS_MAX = 36_500;

/**
 * A day as a template keeps it, counted from the item's first day (its start, or the day it was made): none for one before it, or
 * past the furthest a template names. What keeps an item and what says beforehand what will be kept count alike.
 */
export const templateDayOffset = (first: string, day: string | null): number | undefined => {
  if (day === null) return undefined;
  const days = daysBetween(first, day);
  return days < 0 || days > ITEM_TEMPLATE_DAYS_MAX ? undefined : days;
};

const Day = /* @__PURE__ */ Type.String({ format: 'date' });
/** A day as a template keeps it: how many days after the day it is used. */
const DaysAfter = /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: ITEM_TEMPLATE_DAYS_MAX });

/** One item a template makes. What is optional and left out is the project's default, or none. */
const ItemTemplateNode = /* @__PURE__ */ FromClient({
  /** What the items under it name it by; the template's own, nothing else reads it. */
  key: /* @__PURE__ */ Type.String({ pattern: '^[0-9A-Za-z_-]{1,40}$' }),
  /** The item it is under, named before it: every item but the first has one. */
  parentKey: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ pattern: '^[0-9A-Za-z_-]{1,40}$' }),
  ),
  title: ItemTitle,
  typeId: Uuid,
  /** An open status; none is the project's first open one. */
  statusId: /* @__PURE__ */ Type.Optional(Uuid),
  priority: WorkItemPriority,
  estimateMinutes: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: ESTIMATE_MAX_MINUTES }),
  ),
  body: ItemBody,
  bodyFormat: WorkItemBodyFormat,
  labelIds: /* @__PURE__ */ Type.Array(Uuid, { maxItems: LABELS_PER_ITEM_MAX, uniqueItems: true }),
  /**
   * The values of the project's fields, by field id, as an item holds them (`FieldValue`) but for a day, which is a number of days
   * as `dueOffsetDays` is: a value is read by its field's kind, never by its shape.
   */
  fieldValues: /* @__PURE__ */ Type.Record(FieldIdKey, FieldValue, {
    additionalProperties: false,
    description: `At most ${String(FIELDS_PER_PROJECT_MAX)} fields; more is 400 VALIDATION_FAILED on definition.`,
  }),
  /** Given only while the person is a member; an erased account's id names nobody. */
  assigneeId: /* @__PURE__ */ Type.Optional(Uuid),
  startOffsetDays: /* @__PURE__ */ Type.Optional(DaysAfter),
  dueOffsetDays: /* @__PURE__ */ Type.Optional(DaysAfter),
});
export type ItemTemplateNode = Static<typeof ItemTemplateNode>;

/**
 * What a template holds besides its name, version 1: the items it makes, the first the item itself and the rest under it, each
 * after the one it is under. Nothing else is taken (`additionalProperties: false`). What the shape cannot say is
 * `itemTemplateDefinitionFault`'s.
 */
export const ItemTemplateDefinition = /* @__PURE__ */ FromClient({
  v: /* @__PURE__ */ Type.Literal(1),
  /**
   * Whether the item itself holds others, as an epic does. Kept beside its type, so that a type deleted since is replaced by
   * one of the same kind. What is under it never does.
   */
  contains: /* @__PURE__ */ Type.Boolean(),
  items: /* @__PURE__ */ Type.Array(ItemTemplateNode, {
    minItems: 1,
    maxItems: ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1,
  }),
});
export type ItemTemplateDefinition = Static<typeof ItemTemplateDefinition>;

/** The size a definition is held to: the octets of its compact JSON. */
export const itemTemplateDefinitionBytes = (definition: ItemTemplateDefinition): number =>
  new TextEncoder().encode(JSON.stringify(definition)).length;

/**
 * What a definition over the size is refused with. A window that reads it from an item (`fromItemId`) knows its refusal by it,
 * and says which text is too long in its own words.
 */
export const ITEM_TEMPLATE_TOO_LARGE_MESSAGE = `At most ${String(ITEM_TEMPLATE_DEFINITION_MAX_BYTES)} bytes are kept: the descriptions are too long together.`;

/**
 * What a definition's shape cannot say, each refused `400` on `definition`: a key twice, an item under none or under one not
 * named before it (which also rules out a circle), a first item under another, more levels than a project has, a start after its
 * due day, more field values than a project has fields, and more octets than are kept.
 */
export type ItemTemplateDefinitionFault =
  | 'key-repeated'
  | 'parent-unknown'
  | 'first-under-another'
  | 'too-deep'
  | 'start-after-due'
  | 'too-many-values'
  | 'too-large';

/** Whether a start stands after its due day, both given: days as `YYYY-MM-DD`, or offsets in days. */
export const startsAfter = <Day extends number | string>(
  start: Day | null | undefined,
  due: Day | null | undefined,
): boolean =>
  start !== null && start !== undefined && due !== null && due !== undefined && start > due;

/** How the items stand under each other, or what is wrong with it. */
const levelsFault = (
  items: readonly ItemTemplateNode[],
): Extract<
  ItemTemplateDefinitionFault,
  'key-repeated' | 'parent-unknown' | 'first-under-another' | 'too-deep'
> | null => {
  const levels = new Map<string, number>();
  for (const { key, parentKey } of items) {
    if (levels.has(key)) return 'key-repeated';
    if (levels.size === 0) {
      if (parentKey !== undefined) return 'first-under-another';
      levels.set(key, 1);
      continue;
    }
    const above = parentKey === undefined ? undefined : levels.get(parentKey);
    if (above === undefined) return 'parent-unknown';
    if (above === WORK_ITEM_DEPTH_MAX) return 'too-deep';
    levels.set(key, above + 1);
  }
  return null;
};

/** The first thing wrong with a definition of the right shape, or null. */
export const itemTemplateDefinitionFault = (
  definition: ItemTemplateDefinition,
): ItemTemplateDefinitionFault | null => {
  const levels = levelsFault(definition.items);
  if (levels !== null) return levels;
  if (definition.items.some((item) => startsAfter(item.startOffsetDays, item.dueOffsetDays)))
    return 'start-after-due';
  if (
    definition.items.some((item) => Object.keys(item.fieldValues).length > FIELDS_PER_PROJECT_MAX)
  )
    return 'too-many-values';
  if (itemTemplateDefinitionBytes(definition) > ITEM_TEMPLATE_DEFINITION_MAX_BYTES)
    return 'too-large';
  return null;
};

/** The most templates a project keeps: a list somebody reads, not a library. */
export const ITEM_TEMPLATES_PER_PROJECT_MAX = 50;
/** The longest name of a template, in characters. */
export const ITEM_TEMPLATE_NAME_MAX = 60;
/** The longest name key the table holds, as a saved view's (`savedViewNameKey`): a name that folds to more is refused `400` on `name`. */
export const ITEM_TEMPLATE_NAME_KEY_MAX = 240;

const ItemTemplateName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: ITEM_TEMPLATE_NAME_MAX,
  format: 'name',
});

/**
 * What a definition named that its project no longer has, and how many of each: a type (its place taken by the project's first of
 * the same kind), a status (by the first open one), a label, a field, an option, or somebody who may no longer be given an item.
 */
export const ITEM_TEMPLATE_LEFT_KINDS = [
  'type',
  'status',
  'label',
  'field',
  'option',
  'person',
] as const;
export type ItemTemplateLeftKind = (typeof ITEM_TEMPLATE_LEFT_KINDS)[number];
export const ItemTemplateLeft = /* @__PURE__ */ Type.Object({
  kind: /* @__PURE__ */ Type.Union(
    ITEM_TEMPLATE_LEFT_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
  ),
  count: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
});
export type ItemTemplateLeft = Static<typeof ItemTemplateLeft>;

/** A template as a list names it: enough to choose one by. */
export const ItemTemplateSummary = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  /** Whether the item it makes holds others, as an epic does: only who may make one may use it. */
  contains: /* @__PURE__ */ Type.Boolean(),
  /** How many items it makes under the item itself. */
  itemsUnder: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  createdBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type ItemTemplateSummary = Static<typeof ItemTemplateSummary>;

/** `GET …/item-templates` — the project's templates in its order. */
export const ItemTemplates = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  templates: /* @__PURE__ */ Type.Array(ItemTemplateSummary),
});
export type ItemTemplates = Static<typeof ItemTemplates>;

/**
 * One template whole, its definition as the project stands now: what it named that is gone is left out of it and counted in
 * `left`, so what is read is what a use of it would make, and what a save would keep.
 */
export const ItemTemplate = /* @__PURE__ */ Type.Composite([
  ItemTemplateSummary,
  /* @__PURE__ */ Type.Object({
    definition: ItemTemplateDefinition,
    left: /* @__PURE__ */ Type.Array(ItemTemplateLeft),
  }),
]);
export type ItemTemplate = Static<typeof ItemTemplate>;

/**
 * `POST …/item-templates` — a template, last in the project's order: `id` a UUIDv7 the client made, so a request sent again finds
 * it; what it holds read from an item of the project with what is under it.
 */
export const CreateItemTemplateRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: ItemTemplateName,
  fromItemId: Uuid,
});
export type CreateItemTemplateRequest = Static<typeof CreateItemTemplateRequest>;

/**
 * `PATCH …/item-templates/:templateId` — a new name, what it holds given anew or read again from an item, or both.
 * `expectedUpdatedAt` is the template as it was read: one changed since is `409 ITEM_TEMPLATE_CHANGED`, nothing written.
 */
export const UpdateItemTemplateRequest = /* @__PURE__ */ FromClient({
  expectedUpdatedAt: Timestamp,
  name: /* @__PURE__ */ Type.Optional(ItemTemplateName),
  definition: /* @__PURE__ */ Type.Optional(ItemTemplateDefinition),
  fromItemId: /* @__PURE__ */ Type.Optional(Uuid),
});
export type UpdateItemTemplateRequest = Static<typeof UpdateItemTemplateRequest>;

/**
 * `POST …/item-templates/:templateId/items` — makes the template's items. `id` is the item's own, a UUIDv7 the client made, so a
 * request sent again finds what it made. The rest is what the person chose for the item itself, each in the template's place:
 * `null` is none, and what is left out is the template's.
 */
export const UseItemTemplateRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  title: /* @__PURE__ */ Type.Optional(ItemTitle),
  body: /* @__PURE__ */ Type.Optional(ItemBody),
  /** How the body given with it is written, `plain` when not given; refused without a body. */
  bodyFormat: /* @__PURE__ */ Type.Optional(WorkItemBodyFormat),
  priority: /* @__PURE__ */ Type.Optional(WorkItemPriority),
  assigneeId: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  ),
  typeId: /* @__PURE__ */ Type.Optional(Uuid),
  statusId: /* @__PURE__ */ Type.Optional(Uuid),
  parentId: /* @__PURE__ */ Type.Optional(Uuid),
  startsOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
  dueOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
});
export type UseItemTemplateRequest = Static<typeof UseItemTemplateRequest>;

/**
 * What a use of a template made: `201` with the item itself first, or `200` where the same `id` had made it, with those of
 * them that are still there, as they are now and not as they were made. `left` counts what the template named that is gone; a repeat says none, as it is the first answer's to say.
 */
export const MadeFromItemTemplate = /* @__PURE__ */ Type.Object({
  items: /* @__PURE__ */ Type.Array(WorkItem),
  left: /* @__PURE__ */ Type.Array(ItemTemplateLeft),
});
export type MadeFromItemTemplate = Static<typeof MadeFromItemTemplate>;

/** `PUT …/item-templates/order` — every template of the project, each once, in its new order. */
export const ReorderItemTemplatesRequest = /* @__PURE__ */ FromClient({
  ids: /* @__PURE__ */ Type.Array(Uuid, {
    maxItems: ITEM_TEMPLATES_PER_PROJECT_MAX,
    uniqueItems: true,
  }),
});
export type ReorderItemTemplatesRequest = Static<typeof ReorderItemTemplatesRequest>;
