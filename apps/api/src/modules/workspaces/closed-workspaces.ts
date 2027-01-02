/**
 * The workspaces of a person that are closed and that they are still told of, in one statement, since `GET /api/me` asks for
 * both each time: the deletions an owner can take back (D-242), and what the server's administrator suspended (D-569).
 */
import type { Executor } from '@purlay/db';
import type { SuspendedWorkspace, Workspace, WorkspaceDeletion } from '@purlay/types';
import { activeWorkspaceMembership } from '../../platform/tenancy';
import { suspendedWorkspace } from '../../platform/workspace-standing';
import { purgeAtFor } from './deletion';

export interface ClosedWorkspaces {
  /** Owned, asked for and not yet claimed by the job: the soonest to go first. */
  readonly scheduledDeletions: readonly WorkspaceDeletion[];
  /** Everybody's who is in it, a guest's whose access is live too; of a company's session its own alone. */
  readonly suspendedWorkspaces: readonly SuspendedWorkspace[];
}

/** Not scoped by a context, as `membershipsOf` is not: the filter is the person. */
export const closedWorkspacesOf = async (
  executor: Executor,
  userId: string,
): Promise<ClosedWorkspaces> => {
  const rows = await executor
    .selectFrom('workspace_members')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select([
      'workspaces.id',
      'workspaces.name',
      'workspaces.slug',
      'workspaces.avatar_url',
      'workspaces.deleted_at',
      'workspaces.suspended_at',
      'workspaces.suspension_reason',
    ])
    .where('workspace_members.user_id', '=', userId)
    .where((eb) =>
      eb.or([
        eb.and([
          eb('workspace_members.role', '=', 'owner'),
          eb('workspaces.deleted_at', 'is not', null),
          eb('workspaces.purge_started_at', 'is', null),
        ]),
        eb.and([
          suspendedWorkspace('workspaces'),
          activeWorkspaceMembership({ visibilityOnly: true }),
        ]),
      ]),
    )
    .orderBy('workspaces.deleted_at', 'asc')
    .orderBy('workspaces.suspended_at', 'asc')
    .orderBy('workspaces.id', 'asc')
    .execute();
  const scheduledDeletions: WorkspaceDeletion[] = [];
  const suspendedWorkspaces: SuspendedWorkspace[] = [];
  for (const row of rows) {
    const workspace: Workspace = {
      id: row.id,
      name: row.name,
      slug: row.slug,
      avatarUrl: row.avatar_url,
    };
    if (row.deleted_at !== null)
      scheduledDeletions.push({ workspace, purgeAt: purgeAtFor(new Date(row.deleted_at)) });
    else if (row.suspended_at !== null && row.suspension_reason !== null)
      suspendedWorkspaces.push({
        workspace,
        suspendedAt: new Date(row.suspended_at).toISOString(),
        reason: row.suspension_reason,
      });
  }
  return { scheduledDeletions, suspendedWorkspaces };
};
