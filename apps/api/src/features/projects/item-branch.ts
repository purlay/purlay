/**
 * An item with what is under it, as it is read to be made again: kept as a template (`item-template-source.ts`, D-516) or copied
 * (`item-copy.ts`, D-526). Read without a lock on the items: one changed at the same moment is read as it was or as it is, and
 * either is an item somebody saw.
 */
import { ITEM_TEMPLATE_ITEMS_UNDER_MAX, type ItemTemplateNode } from '@purlay/types';
import { labelsWornBy } from './item-labels';
import { ITEM_COLUMNS, toWorkItem, type ItemRow } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/** An item first, then what is under it, a parent before what it holds and each set in its order. */
export type Branch = readonly [ItemRow, ...ItemRow[]];

/** The items under these, in their order, one more than are taken at the most, so that too many are known as such. */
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

/** The item and what is under it; `null` for more than `ITEM_TEMPLATE_ITEMS_UNDER_MAX`. */
export const branchOf = async (transaction: ProjectsTx, root: ItemRow): Promise<Branch | null> => {
  const children = await childrenOf(transaction, [root.id]);
  const grandchildren = await childrenOf(
    transaction,
    children.map((child) => child.id),
  );
  return children.length + grandchildren.length > ITEM_TEMPLATE_ITEMS_UNDER_MAX
    ? null
    : [root, ...children, ...grandchildren];
};

/** What of a definition's item a day may be in, which each reader keeps in its own way. */
type Dated = Pick<ItemTemplateNode, 'fieldValues' | 'startOffsetDays' | 'dueOffsetDays'>;

/**
 * The branch as the items of a definition, in its order, keyed by where each stands in it. A done status is not kept, since what is
 * made is yet to be done. `datedOf` answers what is kept of an item's days and of its values.
 */
export const nodesOf = async (
  transaction: ProjectsTx,
  rows: Branch,
  datedOf: (row: ItemRow) => Dated,
): Promise<ItemTemplateNode[]> => {
  const [root] = rows;
  const ids = rows.map((row) => row.id);
  const labels = await labelsWornBy(transaction, ids);
  const keyOf = new Map(ids.map((id, at) => [id, String(at)]));
  return rows.map((row) => {
    const item = toWorkItem(row);
    // An item of a project has a type, by the table's own check.
    if (item.typeId === null) throw new Error(`item ${item.id} of a project has no type`);
    const parentKey = row === root || item.parentId === null ? undefined : keyOf.get(item.parentId);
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
      ...(item.assigneeId === null ? {} : { assigneeId: item.assigneeId }),
      ...datedOf(row),
    };
  });
};
