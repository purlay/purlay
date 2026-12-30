/**
 * Who sees a workspace's projects (D-514): every project is seen by every member of its workspace who reaches the module, so
 * the one read is of the workspace. What tells sockets about a project tells these and nobody else.
 */
import { companySignInInForce, membershipReachesModule } from '../../platform/tenancy';
import type { ProjectsTx } from './schema';

/**
 * How widely those told spread the reads that follow, where the workspace has a sign-in policy or a company sign-in: such a
 * read asks more of the database, and 500 open screens reading within the client's own two seconds had reads refused (D-514).
 */
const SIGN_IN_READ_WITHIN_MS = 5_000;

interface ProjectAudience {
  readonly userIds: readonly string[];
  readonly readWithinMs?: number;
}

/**
 * A member whose account is not erased, or a guest whose access is live and names projects (`membershipReachesModule`). The
 * workspace's grant of the module is the caller's request having reached it.
 *
 * Nobody where a policy stands beside a company sign-in: the reads that would follow ask so much there that they slow everyone
 * else, however widely they were spread, and a screen there reads as it did without a frame (D-514).
 */
export const projectAudience = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<ProjectAudience> => {
  const members = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select([
      'workspace_members.user_id',
      'workspaces.access_policy_epoch',
      companySignInInForce(workspaceId).as('company_sign_in'),
    ])
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule('projects'))
    .execute();
  // Both are the workspace's, the same on every row. An epoch above 0 says there is or was a policy.
  const policy = members.some((member) => member.access_policy_epoch !== '0');
  const companySignIn = members.some((member) => member.company_sign_in);
  if (policy && companySignIn) return { userIds: [] };
  return {
    userIds: members.map((member) => member.user_id),
    ...(policy || companySignIn ? { readWithinMs: SIGN_IN_READ_WITHIN_MS } : {}),
  };
};
