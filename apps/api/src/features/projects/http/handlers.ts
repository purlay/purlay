/**
 * A workspace's work items through HTTP (D-364, D-254): the list, one item, make, change and delete. Nothing here tells a socket: an
 * item has no frame, and a client reads again (`MODULES.md` §11).
 */
import {
  CreateWorkItemRequest,
  UpdateWorkItemRequest,
  WorkItemQuery,
  type ChangedWorkItem,
  type WorkItem,
  type WorkItemPage,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import { createWorkItem, deleteWorkItem, updateWorkItem } from '../work-items';
import { workItemOf, workItemPage } from '../list';
import { requireWriter } from '../item-row';
import { idIn, requireItemInUse, requireProjectInUse } from '../write-rule';

// Every statement these routes run is held to the projects module's share of the database by the database they are
// handed (`../budget.ts`, `platform/module-budget.ts`). Who may ask is settled first, by the core's read of
// the membership, outside the share: a person who is not in the workspace must not be able to hold its slots. A write then
// passes the one rule of `../write-rule.ts` (D-371) before its body is read: a guest, and an archived project, are refused
// whatever the body says.

/**
 * `GET /api/workspaces/:workspaceId/work-items?project=&state=&status=&assignee=&parent=&due_from=&due_to=&order=&before=&after=&limit=`
 * — newest first, or in due order.
 */
export const listWorkItems = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<WorkItemPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(WorkItemQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await workItemPage(transaction, context, query),
  );
};

/** `GET /api/workspaces/:workspaceId/work-items/:itemId` — the item as it is now. */
export const getWorkItem = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItem> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await workItemOf(transaction, context, itemId),
  );
};

/** `POST /api/workspaces/:workspaceId/work-items` — `201` with the item, open. */
export const postWorkItem = async (
  { auth, database, clock, inbox, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<WorkItem> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { item, told } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireProjectInUse(transaction, context, idIn(body, 'projectId'));
    const input = validated(CreateWorkItemRequest, body, IN_CHARACTERS);
    return await createWorkItem(transaction, clock, context, permissions, input, inbox);
  });
  await inbox.announce(told);
  return item;
};

/** `PATCH /api/workspaces/:workspaceId/work-items/:itemId` — the item as it is now; a change of status tells the build. */
export const patchWorkItem = async (
  { auth, database, clock, inbox, publishFact, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<ChangedWorkItem> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { item, told, previousUpdatedBy } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    // The project it is in, and the one it would move into.
    await requireItemInUse(transaction, context, itemId);
    await requireProjectInUse(transaction, context, idIn(body, 'projectId'));
    const input = validated(UpdateWorkItemRequest, body, IN_CHARACTERS);
    return await updateWorkItem(
      transaction,
      clock,
      context,
      permissions,
      itemId,
      input,
      inbox,
      publishFact,
    );
  });
  await inbox.announce(told);
  return { ...item, previousUpdatedBy };
};

/** `DELETE /api/workspaces/:workspaceId/work-items/:itemId` — `204`; for its creator, or an owner or an admin. */
export const removeWorkItem = async (
  { auth, database, clock, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<void> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireItemInUse(transaction, context, itemId);
    await deleteWorkItem(transaction, clock, context, permissions, itemId);
  });
};
