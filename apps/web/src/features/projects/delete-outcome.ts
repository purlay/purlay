/**
 * Whether an item was deleted, asked of a delete that failed: the one place that says, for whatever asks an item to be deleted.
 * A failure is not the same as "not deleted": the answer may have been lost after the server made the delete, and somebody
 * else may have deleted the item first.
 */
import type { ProjectsApi } from '../../data/endpoints/projects';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';

export type DeleteOutcome =
  /** The delete was made: its answer was lost. */
  | 'deleted'
  /** The server says there is no such item to delete: somebody else deleted it first. */
  | 'already-gone'
  /** Refused, or lost and the server still holds the item. */
  | 'kept'
  /** Lost, and the item cannot be read either. */
  | 'unknown';

const isGone = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'WORK_ITEM_NOT_FOUND';

export const deleteOutcome = async (
  api: Pick<ProjectsApi, 'workItem'>,
  workspaceId: string,
  itemId: string,
  failure: unknown,
): Promise<DeleteOutcome> => {
  if (isGone(failure)) return 'already-gone';
  if (!isUnconfirmedMutation(failure)) return 'kept';
  try {
    await api.workItem(workspaceId, itemId);
    return 'kept';
  } catch (read) {
    return isGone(read) ? 'deleted' : 'unknown';
  }
};
