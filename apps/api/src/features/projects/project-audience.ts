/**
 * Who sees a workspace's projects (D-514): every project is seen by every member of its workspace who reaches the module, so
 * the one read is of the workspace. What tells sockets about a project tells these and nobody else.
 */
import { membershipReachesModule } from '../../platform/tenancy';
import type { ProjectsTx } from './schema';

/**
 * A member whose account is not erased, or a guest whose access is live and names projects (`membershipReachesModule`). The
 * workspace's grant of the module is the caller's request having reached it.
 */
export const projectAudience = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<readonly string[]> => {
  const members = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('workspace_members.user_id')
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule('projects'))
    .execute();
  return members.map((member) => member.user_id);
};
