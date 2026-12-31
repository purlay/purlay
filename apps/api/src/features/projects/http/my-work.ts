/**
 * My work's personal sections through HTTP (D-386, plan G4): `my-work` and its placements; and the read of every project's items
 * (`all-items`, D-550), a list of the workspace's own as those are. Who may ask is settled by the core's read of the membership, outside the module's share, as every route of projects does. A write then passes the one rule of
 * `../write-rule.ts` (D-371) in part: an item of an archived project is refused, before the body is read where the item is
 * named by the path; a guest is not, as a placement changes no item (D-386). Every write is a state-changing `/api/` request,
 * so it spends the person's write budget (`ingress/http/rate-limit.ts`); a bulk write is one request, bounded by
 * `MY_WORK_PLACEMENTS_PER_REQUEST_MAX`.
 */
import {
  AllItemsQuery,
  MyWorkItemsQuery,
  MyWorkQuery,
  PlaceMyWorkBulkRequest,
  PlaceMyWorkRequest,
  type MyWorkPage,
  type PlacedMyWork,
  type PlacedMyWorkBulk,
  type WorkItemPage,
} from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { allItemsPage } from '../all-items';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { myWorkPage, placeMyWorkItem, placeMyWorkItems, unplaceMyWorkItem } from '../my-work';
import { myWorkItemsPage } from '../my-work-lists';
import { requireItemInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** `GET /api/workspaces/:workspaceId/my-work?state=&completed_from=&after=&limit=` — the caller's own work, with each item's placement. */
export const listMyWork = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<MyWorkPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(MyWorkQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await myWorkPage(transaction, context, query),
  );
};

/** `GET /api/workspaces/:workspaceId/my-work/items?list=&state=&before=&limit=` — the items the caller made, or follows (D-532). */
export const listMyWorkItems = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<WorkItemPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(MyWorkItemsQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await myWorkItemsPage(transaction, context, query),
  );
};

/** `GET /api/workspaces/:workspaceId/all-items?filter=&only=&sort=&after=&limit=` — the items of every project (D-550). */
export const listAllItems = async (
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<WorkItemPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(AllItemsQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await allItemsPage(database, clock, context, query);
};

/**
 * A write of the caller's placements: a live session, then the write, in one transaction. A guest let into projects writes
 * their own placements too: a placement is their private plan and changes no item (D-386), unlike every other write of
 * projects (D-371). What they may place is what they can see and is assigned to them, as for anybody.
 */
const writePlacements = async <Answer>(
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
    return await write(transaction, context);
  });
};

/** `PUT /api/workspaces/:workspaceId/my-work/placements/:itemId` — the item's placement as it is now. */
export const putMyWorkPlacement = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<PlacedMyWork> =>
  await writePlacements(dependencies, request, workspaceId, async (transaction, context) => {
    await requireItemInUse(transaction, context, itemId);
    const input = validated(PlaceMyWorkRequest, body);
    return await placeMyWorkItem(transaction, dependencies.clock, context, itemId, input);
  });

/** `DELETE /api/workspaces/:workspaceId/my-work/placements/:itemId` — `204`, placed or not. */
export const removeMyWorkPlacement = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<void> => {
  await writePlacements(dependencies, request, workspaceId, async (transaction, context) => {
    await requireItemInUse(transaction, context, itemId);
    await unplaceMyWorkItem(transaction, context, itemId);
  });
};

/** `PUT /api/workspaces/:workspaceId/my-work/placements` — every item named, with its placement as it is now. */
export const putMyWorkPlacements = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<PlacedMyWorkBulk> =>
  await writePlacements(dependencies, request, workspaceId, async (transaction, context) => {
    const input = validated(PlaceMyWorkBulkRequest, body);
    return {
      placements: await placeMyWorkItems(transaction, dependencies.clock, context, input),
    };
  });
