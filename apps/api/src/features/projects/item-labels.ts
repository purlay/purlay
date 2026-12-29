/**
 * The labels an item wears (D-439): its project's, given whole and in order, at most `LABELS_PER_ITEM_MAX` (the contract's, and
 * the table's ten places). A change of them is a change of the item (`work-items.ts`): its time and author of change move, so a
 * guarded change made against an older reading is refused. Leaving its project, an item takes them off first, in the move's
 * transaction: its rows name the item by the project it is in (`projects/0029`), so the database refuses the move otherwise.
 */
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import type { ProjectsTx } from './schema';

/** The labels an item wears, in its order. */
export const labelIdsOf = async (
  transaction: ProjectsTx,
  itemId: string,
): Promise<readonly string[]> => (await labelsWornBy(transaction, [itemId])).get(itemId) ?? [];

/** The labels each of these items wears, in its order; an item that wears none is not answered. */
export const labelsWornBy = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const worn = new Map<string, string[]>();
  if (itemIds.length === 0) return worn;
  const rows = await transaction
    .selectFrom('work_item_labels')
    .select(['work_item_id', 'label_id'])
    .where('work_item_id', 'in', itemIds)
    .orderBy('position')
    .execute();
  for (const row of rows)
    worn.set(row.work_item_id, [...(worn.get(row.work_item_id) ?? []), row.label_id]);
  return worn;
};

/** The project of each label named, of these projects, held for key share by id: a label of another project is not answered. */
export const holdLabels = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
  labelIds: readonly string[],
): Promise<ReadonlyMap<string, string>> => {
  if (projectIds.length === 0 || labelIds.length === 0) return new Map();
  const found = await transaction
    .selectFrom('project_labels')
    .select(['id', 'project_id'])
    .where('project_id', 'in', projectIds)
    .where('id', 'in', labelIds)
    .orderBy('id')
    .forKeyShare()
    .execute();
  return new Map(found.map((label) => [label.id, label.project_id]));
};

/**
 * Checks the labels a change gives against the project the item will be in, and holds them for key share (`lock-order.ts`,
 * level 4) so none is deleted before the change commits: an item in no project wears none, and every one is a label of that
 * project, else `400` on `labelIds`. The contract has already held them to ten, each once.
 */
export const requireLabelsOf = async (
  transaction: ProjectsTx,
  projectId: string | null,
  labelIds: readonly string[],
): Promise<void> => {
  requireLabelsAmong(
    projectId === null ? new Map() : await holdLabels(transaction, [projectId], labelIds),
    projectId,
    labelIds,
  );
};

/** The rule of `requireLabelsOf`, on the labels as they were held (`holdLabels`). */
export const requireLabelsAmong = (
  held: ReadonlyMap<string, string>,
  projectId: string | null,
  labelIds: readonly string[],
): void => {
  if (labelIds.length === 0) return;
  if (projectId === null)
    throw invalid('labelIds', 'An item in no project wears no labels: put it in a project first.');
  if (labelIds.some((id) => held.get(id) !== projectId))
    throw invalid('labelIds', 'Choose labels of the item’s project.');
};

/** Whether two lists of labels are one: the same labels in the same order. */
export const sameLabels = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, at) => id === b[at]);

/** Takes every label off the items: before a move out of its project, whose labels an item's row may then no longer name. */
export const takeLabelsOff = async (
  transaction: ProjectsTx,
  itemIds: readonly string[],
): Promise<void> => {
  if (itemIds.length === 0) return;
  await transaction.deleteFrom('work_item_labels').where('work_item_id', 'in', itemIds).execute();
};

/** An item and the labels it is to wear, in their order. */
interface Labelled {
  readonly id: string;
  readonly project_id: string | null;
  readonly labelIds: readonly string[];
}

/** Puts the labels on the items, in their order, after `takeLabelsOff`: one statement, each item's places 0 to 9. */
export const putLabelsOn = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  items: readonly Labelled[],
): Promise<void> => {
  const rows = items.flatMap(({ id, project_id: projectId, labelIds }) =>
    projectId === null
      ? []
      : labelIds.map((labelId, position) => ({
          workspace_id: context.workspaceId,
          project_id: projectId,
          work_item_id: id,
          label_id: labelId,
          position,
        })),
  );
  if (rows.length > 0) await transaction.insertInto('work_item_labels').values(rows).execute();
};
