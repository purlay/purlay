/**
 * What became of a delete (D-508), the one place that tells: the panel, the List, the Board and the bulk bar ask here. An answer that was
 * lost (`NETWORK`, a proxy's own page, a server that broke off) is no refusal: the server may have deleted the item before it, so the
 * trash is asked, and a delete that was made is one like any other, with its Undo. An item that is not there any more was deleted by
 * somebody else meanwhile.
 */
import type { DeletedWorkItem } from '@purlay/types';
import { isUnconfirmedMutation } from '../../data/errors';
import { codeOf } from '../../data/failure';
import type { ProjectsApi } from '../../data/endpoints/projects';

export type DeleteOutcome =
  /** In the trash; `null` from a server older than the trash, which deleted it for good. */
  | { readonly state: 'moved'; readonly deleted: DeletedWorkItem | null }
  /** Gone before this delete, by somebody else, or with the item it was under. */
  | { readonly state: 'already' }
  | { readonly state: 'refused'; readonly failure: unknown }
  /** Neither the delete nor the trash was answered: nobody here knows. */
  | { readonly state: 'unsure'; readonly failure: unknown };

/** How long the trash is waited for once an answer was lost: the item stands on the screen meanwhile. */
const ASKED_FOR_MS = 10_000;

const askTheTrash = async (
  api: ProjectsApi,
  workspaceId: string,
  itemId: string,
  failure: unknown,
): Promise<DeleteOutcome> => {
  try {
    const { entry } = await api.trashedItem(workspaceId, itemId, AbortSignal.timeout(ASKED_FOR_MS));
    // Whoever deleted an item may put it back; one they may not, or that went under another, was somebody else's delete.
    return entry.itemId === itemId && entry.mayRestore
      ? { state: 'moved', deleted: { deletionId: entry.deletionId, subItems: entry.subItems } }
      : { state: 'already' };
  } catch (unanswered) {
    // Not in the trash, it was not deleted; any other answer says nothing of the item.
    return { state: codeOf(unanswered) === 'WORK_ITEM_NOT_FOUND' ? 'refused' : 'unsure', failure };
  }
};

export const deleteOutcomeOf = async (
  api: ProjectsApi,
  workspaceId: string,
  itemId: string,
): Promise<DeleteOutcome> => {
  try {
    return { state: 'moved', deleted: await api.deleteWorkItem(workspaceId, itemId) };
  } catch (failure) {
    if (codeOf(failure) === 'WORK_ITEM_NOT_FOUND') return { state: 'already' };
    if (!isUnconfirmedMutation(failure)) return { state: 'refused', failure };
    return await askTheTrash(api, workspaceId, itemId, failure);
  }
};
