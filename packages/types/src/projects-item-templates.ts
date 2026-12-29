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
import { FromClient, Uuid } from './models';
import {
  ESTIMATE_MAX_MINUTES,
  FieldIdKey,
  ItemBody,
  ItemTitle,
  LABELS_PER_ITEM_MAX,
  WORK_ITEM_DEPTH_MAX,
  WorkItemBodyFormat,
  WorkItemPriority,
} from './projects';
import { FieldValue, FIELDS_PER_PROJECT_MAX } from './projects-fields';

/** The most items a template makes under its own: one use of it is one transaction. */
export const ITEM_TEMPLATE_ITEMS_UNDER_MAX = 50;
/**
 * The largest definition, in octets of its compact JSON (`itemTemplateDefinitionBytes`). A request's body is held to 64 KiB at the
 * edge, so whatever is stored can be sent back with its name and its guard beside it.
 */
export const ITEM_TEMPLATE_DEFINITION_MAX_BYTES = 57_344;
/** The furthest day a template names, counted from the day it is used: a hundred years, so no date ends past the calendar's. */
export const ITEM_TEMPLATE_DAYS_MAX = 36_500;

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

const startsAfterDue = ({ startOffsetDays, dueOffsetDays }: ItemTemplateNode): boolean =>
  startOffsetDays !== undefined && dueOffsetDays !== undefined && startOffsetDays > dueOffsetDays;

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
  if (definition.items.some(startsAfterDue)) return 'start-after-due';
  if (
    definition.items.some((item) => Object.keys(item.fieldValues).length > FIELDS_PER_PROJECT_MAX)
  )
    return 'too-many-values';
  if (itemTemplateDefinitionBytes(definition) > ITEM_TEMPLATE_DEFINITION_MAX_BYTES)
    return 'too-large';
  return null;
};
