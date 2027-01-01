/** Live guest authority is checked by the database, independently of delayed expiry cleanup. */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import { currentRequest } from './logging';
import { capturedCompanySessionProof } from './company-session';
import { currentWorkspaceContentFence } from './workspace-content-fence';
import { workspaceAccessRequired } from './workspace-content-access';
import { openWorkspace } from './workspace-standing';

/** A guest's access has begun and not ended, by the database's clock: expiry is read here, whatever the cleanup has done. */
const liveGuestWindow = (): RawBuilder<boolean> => sql<boolean>`(
    workspace_members.guest_since <= statement_timestamp()
    and (workspace_members.guest_expires_at is null
      or workspace_members.guest_expires_at > statement_timestamp())
  )`;

/** The canonical guards join this table without an alias; a normal membership keeps its old behavior. */
export const activeWorkspaceMembership = (
  options: { readonly visibilityOnly?: boolean } = {},
): RawBuilder<boolean> => {
  const request = currentRequest();
  const sessionId = request?.companySession === undefined ? undefined : request.sessionId;
  const source =
    request?.companySession === undefined
      ? sql<boolean>`true`
      : sessionId === undefined
        ? sql<boolean>`false`
        : sql<boolean>`(
    workspace_members.user_id <> ${request.companySession.userId} or exists (
      select 1 from sessions as company_source
      where company_source.id = ${sessionId}
        and company_source.user_id = workspace_members.user_id
        and company_source.company_workspace_id = workspace_members.workspace_id
        and company_source.expires_at > statement_timestamp()
        and ${capturedCompanySessionProof(sessionId, sql<string>`workspace_members.workspace_id`, sql<string>`workspace_members.user_id`, request.companySession.directoryId)}
    )
  )`;
  const content =
    options.visibilityOnly === true ? sql<boolean>`true` : currentWorkspaceContentFence();
  return sql<boolean>`${source} and ${content} and (
  workspace_members.access_kind = 'member'
  or (workspace_members.access_kind = 'guest' and ${liveGuestWindow()})
)`;
};

/** A streaming handoff rechecks its previously captured authority; it cannot adopt a new proof. */
export const requireCapturedWorkspaceAccess = async (
  executor: Executor,
  userId: string,
  workspaceId: string,
): Promise<void> => {
  const fence = currentRequest()?.workspaceFences?.get(workspaceId);
  if (fence?.userId !== userId) throw workspaceAccessRequired(workspaceId);
  const live = await executor
    .selectFrom('workspace_members')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select('workspace_members.workspace_id')
    .where('workspace_members.user_id', '=', userId)
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where(openWorkspace('workspaces'))
    .where(activeWorkspaceMembership())
    .executeTakeFirst();
  if (live === undefined) throw workspaceAccessRequired(workspaceId);
};

/**
 * Whether the person of the joined `workspace_members` row may open `module` in the workspace, by the rule the guard applies to a
 * request (`readWorkspaceMembership`): a full member, or a guest whose access is live and names the module. For a module that names
 * somebody other than the caller in its record (an assignee): the caller's own fences are the guard's, and the workspace's grant of
 * the module is the caller's request having reached it.
 */
export const membershipReachesModule = (module: string): RawBuilder<boolean> => sql<boolean>`(
  workspace_members.access_kind = 'member'
  or (
    workspace_members.access_kind = 'guest'
    and ${liveGuestWindow()}
    and ${module} = any(coalesce(workspace_members.guest_modules, '{}'::text[]))
  )
)`;

/**
 * The same of a person and a workspace that the statement names for each of many. The one row is fetched by its key and not
 * looked for with `exists`: that may be answered from a table of all members, which is what a planner without statistics does.
 */
export const reachesModuleOf = (
  module: string,
  userId: RawBuilder<unknown>,
  workspaceId: RawBuilder<unknown>,
): RawBuilder<boolean> => sql<boolean>`coalesce((
  select ${membershipReachesModule(module)} from workspace_members
  where workspace_members.workspace_id = ${workspaceId} and workspace_members.user_id = ${userId}
), false)`;

/**
 * Whether the workspace has a company sign-in in force. Of the workspace, not of a row: read once a statement. One that was
 * removed is never enabled, which the table itself holds.
 */
export const companySignInInForce = (
  workspaceId: string,
): RawBuilder<boolean> => sql<boolean>`exists (
  select 1 from workspace_identity_connections as company
  where company.workspace_id = ${workspaceId} and company.enabled
)`;
