/** Which workspaces a letter about what was missed may speak of now, and which of their channels (D-240, D-569). */
import { sql, type RawBuilder } from '@purlay/db';
import type { ChatTx } from '../schema';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { refusesTheWorkspace, suspendedWorkspace } from '../../../platform/workspace-standing';
import { inDeepWork } from '../../../modules/workspaces/deep-work';
import { visibleChannelIds } from '../channels/guard';

/** Left out where they are chosen: what waits in a suspended workspace would fill every letter, and hold the others back. */
export const outsideSuspendedWorkspaces = (workspaceId: RawBuilder<unknown>): RawBuilder<boolean> =>
  sql<boolean>`not exists (select 1 from workspaces where workspaces.id = ${workspaceId}
    and ${suspendedWorkspace('workspaces')})`;

/**
 * The person's context in a workspace, null where they are no longer in it, or `held` while its administrator has it suspended:
 * what waits there is mailed once it is lifted, and the letters of their other workspaces go on (D-569).
 */
const memberOf = async (
  transaction: ChatTx,
  userId: string,
  workspaceId: string,
): Promise<WorkspaceContext | 'held' | null> => {
  try {
    return await requireWorkspaceMembership(transaction, userId, workspaceId);
  } catch (error) {
    if (refusesTheWorkspace(error))
      return error.body.code === 'WORKSPACE_SUSPENDED' ? 'held' : null;
    throw error;
  }
};

/** What each workspace of these rows is for the person now: held, gone, or the channels they can see. */
export const standing = async (
  transaction: ChatTx,
  userId: string,
  workspaceIds: readonly string[],
  now: Date,
): Promise<ReadonlyMap<string, 'held' | ReadonlySet<string>>> => {
  const result = new Map<string, 'held' | ReadonlySet<string>>();
  for (const workspaceId of workspaceIds) {
    const context = await memberOf(transaction, userId, workspaceId);
    if (context === null) {
      result.set(workspaceId, new Set());
    } else if (
      context === 'held' ||
      (await inDeepWork(transaction, workspaceId, [userId], now)).has(userId)
    ) {
      result.set(workspaceId, 'held');
    } else {
      result.set(workspaceId, new Set(await visibleChannelIds(transaction, context)));
    }
  }
  return result;
};
