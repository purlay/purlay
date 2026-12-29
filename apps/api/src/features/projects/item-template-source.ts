/**
 * An item of the project, with what is under it, as a template keeps it (D-516): its words, settings, labels, values and people,
 * its sub-items in their order, and its days counted from the day it starts, or from the day it was made where it has no start.
 *
 * What is not kept: a done status, since what a template makes is yet to be done; a day before the one it counts from; and its
 * comments, followers, links and history, which are that item's own.
 *
 * Read without a lock: an item changed at the same moment is kept as it was or as it is, and either is an item somebody saw.
 */
import {
  ITEM_TEMPLATE_DAYS_MAX,
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  dayInZone,
  daysBetween,
  zoneOfDays,
  type FieldKind,
  type FieldValue,
  type ItemTemplateDefinition,
  type ItemTemplateNode,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { valuesHeldBy } from './item-fields';
import { labelsWornBy } from './item-labels';
import { ITEM_COLUMNS, invalid, itemNotFound, toWorkItem, type ItemRow } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/** What a template needs to know of the project to read an item of it: which types hold others, and each field's kind. */
export interface SourceProject {
  readonly id: string;
  readonly types: readonly { readonly id: string; readonly contains: boolean }[];
  readonly fields: ReadonlyMap<string, { readonly kind: FieldKind }>;
}

/** The items under these, in their order, one more than a template keeps at the most, so that too many are known as such. */
const childrenOf = async (
  transaction: ProjectsTx,
  parentIds: readonly string[],
): Promise<readonly ItemRow[]> =>
  parentIds.length === 0
    ? []
    : await transaction
        .selectFrom(liveItems())
        .select(ITEM_COLUMNS)
        .where('parent_id', 'in', parentIds)
        .orderBy('rank')
        .orderBy('id')
        .limit(ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1)
        .execute();

/** The day the item's days are counted from: its start, or the day it was made, in the workspace's zone. */
const firstDayOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  item: ItemRow,
): Promise<string> => {
  const start = dayOf(item.starts_on);
  if (start !== null) return start;
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  return dayInZone(zoneOfDays(workspace.time_zone), item.created_at);
};

/** A day as days after the first, or none for one before it or past the furthest a template names. */
const daysAfter = (first: string, day: string | null): number | undefined => {
  if (day === null) return undefined;
  const days = daysBetween(first, day);
  return days < 0 || days > ITEM_TEMPLATE_DAYS_MAX ? undefined : days;
};

const valuesFrom = (
  first: string,
  values: Readonly<Record<string, FieldValue>>,
  fields: SourceProject['fields'],
): Record<string, FieldValue> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([fieldId, value]) => {
      if (fields.get(fieldId)?.kind !== 'date') return [[fieldId, value]];
      const days = daysAfter(first, String(value));
      return days === undefined ? [] : [[fieldId, days]];
    }),
  );

export const templateOfItem = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  project: SourceProject,
  itemId: string,
): Promise<ItemTemplateDefinition> => {
  const root = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', '=', itemId)
    .where('project_id', '=', project.id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (root === undefined) throw itemNotFound();
  const children = await childrenOf(transaction, [root.id]);
  const grandchildren = await childrenOf(
    transaction,
    children.map((child) => child.id),
  );
  const rows = [root, ...children, ...grandchildren];
  if (rows.length > ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1)
    throw invalid(
      'fromItemId',
      `A template keeps at most ${String(ITEM_TEMPLATE_ITEMS_UNDER_MAX)} items under its own: this item has more.`,
    );
  const ids = rows.map((row) => row.id);
  const labels = await labelsWornBy(transaction, ids);
  const values = await valuesHeldBy(transaction, ids);
  const first = await firstDayOf(transaction, context, root);
  const keyOf = new Map(ids.map((id, at) => [id, String(at)]));

  const nodeOf = (row: ItemRow): ItemTemplateNode => {
    const item = toWorkItem(row);
    // An item of a project has a type, by the table's own check.
    if (item.typeId === null) throw new Error(`item ${item.id} of a project has no type`);
    const parentKey = row === root || item.parentId === null ? undefined : keyOf.get(item.parentId);
    const startOffsetDays = daysAfter(first, item.startsOn);
    const dueOffsetDays = daysAfter(first, item.dueOn);
    return {
      key: keyOf.get(item.id) ?? '',
      ...(parentKey === undefined ? {} : { parentKey }),
      title: item.title,
      typeId: item.typeId,
      ...(item.state === 'done' || item.statusId === null ? {} : { statusId: item.statusId }),
      priority: item.priority,
      ...(item.estimateMinutes === null ? {} : { estimateMinutes: item.estimateMinutes }),
      body: item.body,
      bodyFormat: item.bodyFormat,
      labelIds: [...(labels.get(item.id) ?? [])],
      fieldValues: valuesFrom(first, values.get(item.id) ?? {}, project.fields),
      ...(item.assigneeId === null ? {} : { assigneeId: item.assigneeId }),
      ...(startOffsetDays === undefined ? {} : { startOffsetDays }),
      ...(dueOffsetDays === undefined ? {} : { dueOffsetDays }),
    };
  };
  return {
    v: 1,
    contains: project.types.some((type) => type.id === root.type_id && type.contains),
    items: rows.map(nodeOf),
  };
};
