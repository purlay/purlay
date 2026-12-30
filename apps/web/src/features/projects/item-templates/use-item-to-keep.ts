/**
 * An item as it would be kept now, by a template (D-516) or a repeat (D-521): read anew with everything under it. The open page may
 * not show yet what somebody changed, and the server keeps what is there, so that is what is shown before it is replaced.
 */
import type { SnapshotItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import type { ProjectItems } from './template-facts';

export interface ItemToKeep {
  readonly item: SnapshotItem;
  /** The project's items, labels and fields of the same read: an item names its labels by their place in it. */
  readonly has: ProjectItems;
  /** Whether the item has a description, which its row does not say. */
  readonly described: boolean;
  /** When the item was made, which its days are counted from where it has no start. */
  readonly madeAt: string;
}

/** Fails as the server does where the item is not in the project any more. */
export const useItemToKeep = (projectId: string): ((itemId: string) => Promise<ItemToKeep>) => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return async (itemId) => {
    const [{ items, labels = [], fields = [] }, whole] = await Promise.all([
      api.projectSnapshot(workspace.id, projectId),
      api.workItem(workspace.id, itemId),
    ]);
    const item = items.find(({ id }) => id === itemId);
    if (item === undefined)
      throw new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'The item is not in this project any more.');
    return {
      item,
      has: { items, labels, fields },
      described: whole.body.trim() !== '',
      madeAt: whole.createdAt,
    };
  };
};
