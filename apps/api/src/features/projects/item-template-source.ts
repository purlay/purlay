/**
 * An item of the project, with what is under it, as a template keeps it (D-516): its words, settings, labels, values and people,
 * its sub-items in their order, and its days counted from the day it starts, or from the day it was made where it has no start.
 *
 * What is not kept: a done status, since what a template makes is yet to be done; a day before the one it counts from; and its
 * comments, followers, links and history, which are that item's own.
 */
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  templateDayOffset,
  type FieldKind,
  type FieldValue,
  type ItemTemplateDefinition,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { branchOf, nodesOf } from './item-branch';
import { valuesHeldBy } from './item-fields';
import { workspaceDay } from './item-template-ground';
import { ITEM_COLUMNS, invalid, itemNotFound, type ItemRow } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/** What a template needs to know of the project to read an item of it: which types hold others, and each field's kind. */
export interface SourceProject {
  readonly id: string;
  readonly types: readonly { readonly id: string; readonly contains: boolean }[];
  readonly fields: ReadonlyMap<string, { readonly kind: FieldKind }>;
}

/** The day the item's days are counted from: its start, or the day it was made, in the workspace's zone. */
const firstDayOf = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  item: ItemRow,
): Promise<string> => {
  const start = dayOf(item.starts_on);
  return start ?? (await workspaceDay(transaction, context, item.created_at));
};

const valuesFrom = (
  first: string,
  values: Readonly<Record<string, FieldValue>>,
  fields: SourceProject['fields'],
): Record<string, FieldValue> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([fieldId, value]) => {
      if (fields.get(fieldId)?.kind !== 'date') return [[fieldId, value]];
      const days = templateDayOffset(first, String(value));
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
  const rows = await branchOf(transaction, root);
  if (rows === null)
    throw invalid(
      'fromItemId',
      `At most ${String(ITEM_TEMPLATE_ITEMS_UNDER_MAX)} items under one are kept with it: this item has more.`,
    );
  const first = await firstDayOf(transaction, context, root);
  const values = await valuesHeldBy(
    transaction,
    rows.map((row) => row.id),
  );
  return {
    v: 1,
    contains: project.types.some((type) => type.id === root.type_id && type.contains),
    items: await nodesOf(transaction, rows, (row) => {
      const startOffsetDays = templateDayOffset(first, dayOf(row.starts_on));
      const dueOffsetDays = templateDayOffset(first, dayOf(row.due_on));
      return {
        fieldValues: valuesFrom(first, values.get(row.id) ?? {}, project.fields),
        ...(startOffsetDays === undefined ? {} : { startOffsetDays }),
        ...(dueOffsetDays === undefined ? {} : { dueOffsetDays }),
      };
    }),
  };
};
