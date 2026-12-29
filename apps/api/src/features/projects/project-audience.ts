/**
 * Who sees a workspace's projects (D-514): every project is seen by every member of its workspace who reaches the module, so
 * the one read is of the workspace. What tells sockets about a project tells these and nobody else.
 */
import { membershipReachesModule, membershipWithoutCompanySignIn } from '../../platform/tenancy';
import type { ProjectsTx } from './schema';

/**
 * How widely those told spread the reads that follow, where the workspace has or had a sign-in policy: a read there asks
 * more of the database, and 500 open screens reading within the client's own two seconds had reads refused (D-514).
 */
const POLICY_READ_WITHIN_MS = 5_000;

interface ProjectAudience {
  readonly userIds: readonly string[];
  readonly readWithinMs?: number;
}

/**
 * A member whose account is not erased, or a guest whose access is live and names projects (`membershipReachesModule`). The
 * workspace's grant of the module is the caller's request having reached it.
 *
 * Nobody where the workspace has a company sign-in (`membershipWithoutCompanySignIn`): a read by a company session costs so
 * much that the reads which would follow refuse others, and a screen there reads as it did without a frame.
 */
export const projectAudience = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<ProjectAudience> => {
  const members = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select(['workspace_members.user_id', 'workspaces.access_policy_epoch'])
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule('projects'))
    .where(membershipWithoutCompanySignIn())
    .execute();
  const asksSignIn = members.some((member) => member.access_policy_epoch !== '0');
  return {
    userIds: members.map((member) => member.user_id),
    ...(asksSignIn ? { readWithinMs: POLICY_READ_WITHIN_MS } : {}),
  };
};
