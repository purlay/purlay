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
): Promise<readonly string[]> =>
  (
    await transaction
      .selectFrom('work_item_labels')
      .select('label_id')
      .where('work_item_id', '=', itemId)
      .orderBy('position')
      .execute()
  ).map((row) => row.label_id);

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
  if (labelIds.length === 0) return;
  if (projectId === null)
    throw invalid('labelIds', 'An item in no project wears no labels: put it in a project first.');
  const found = await transaction
    .selectFrom('project_labels')
    .select('id')
    .where('project_id', '=', projectId)
    .where('id', 'in', labelIds)
    .forKeyShare()
    .execute();
  if (found.length !== labelIds.length)
    throw invalid('labelIds', 'Choose labels of the item’s project.');
};

/** Whether two lists of labels are one: the same labels in the same order. */
export const sameLabels = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, at) => id === b[at]);

/** Takes every label off the item: before a move out of its project, whose labels its row may then no longer name. */
export const takeLabelsOff = async (transaction: ProjectsTx, itemId: string): Promise<void> => {
  await transaction.deleteFrom('work_item_labels').where('work_item_id', '=', itemId).execute();
};

/** Puts the labels on the item, in their order, after `takeLabelsOff`: one statement, the places 0 to 9. */
export const putLabelsOn = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  item: { readonly id: string; readonly project_id: string | null },
  labelIds: readonly string[],
): Promise<void> => {
  const projectId = item.project_id;
  if (labelIds.length === 0 || projectId === null) return;
  await transaction
    .insertInto('work_item_labels')
    .values(
      labelIds.map((labelId, position) => ({
        workspace_id: context.workspaceId,
        project_id: projectId,
        work_item_id: item.id,
        label_id: labelId,
        position,
      })),
    )
    .execute();
};
