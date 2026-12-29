/**
 * The door of what a project shows its members and no guest: its item templates (D-516) and its items that repeat (D-521). A live
 * session, then the membership by the core's read, outside the module's share, as every route of projects does. A write then passes
 * the one rule of `../write-rule.ts` (D-371): a guest, and an archived project, are refused before the body is read. Who of the
 * members may write is the write's own to say, under the project's row.
 */
import { atomicallyIn } from '../../../modules/auth/sessions';
import {
  requireFullMembership,
  requireWorkspaceMembership,
  type WorkspaceContext,
} from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireProjectInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** The caller: a live session of a full member of the workspace; a guest is refused in the words given. */
export const requireMember = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  guestRefusal: string,
): Promise<{
  readonly userId: string;
  readonly sessionId: string;
  readonly context: WorkspaceContext;
}> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireFullMembership(context, guestRefusal);
  return { userId, sessionId, context };
};

/** A read in one snapshot of the database: what is kept and the project it is fitted to are of one moment. */
export const readAsMember = async <Answer>(
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  guestRefusal: string,
  read: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { context } = await requireMember(dependencies, request, workspaceId, guestRefusal);
  return await snapshotOn(dependencies.database)(
    async (transaction) => await read(transaction, context),
  );
};

/** A write: a member, a project in use, then the write, all in one transaction through the workspace's gate. */
export const writeAsMember = async <Answer>(
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  guestRefusal: string,
  projectId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { sessionId, context } = await requireMember(
    dependencies,
    request,
    workspaceId,
    guestRefusal,
  );
  const { database, clock } = dependencies;
  return await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
    await requireProjectInUse(transaction, context, projectId);
    return await write(transaction, context);
  });
};
