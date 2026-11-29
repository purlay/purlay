/** Projects through HTTP: the list and the create. Nothing here tells a socket. */
import { CreateProjectsItemRequest, type ProjectsItem } from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import { requireSession } from '../../../ingress/http/session';
import { validated } from '../../../ingress/http/validate';
import { createProjectsItem, listProjectsItems } from '../items';

// Who may ask is settled first, by the core's read of the membership, outside the module's share of the database:
// a person who is not in the workspace must not be able to hold its slots.

/** `GET /api/workspaces/:workspaceId/projects` — newest first. */
export const listProjects = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<readonly ProjectsItem[]> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await listProjectsItems(database, context);
};

/** `POST /api/workspaces/:workspaceId/projects` — `201` with the row. */
export const postProjects = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<ProjectsItem> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const input = validated(CreateProjectsItemRequest, body);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await createProjectsItem(transaction, clock, context, input);
  });
};
