/**
 * A workspace's work items through HTTP (D-364, D-254): the list, one item, make, change and delete. Nothing here tells a socket: an
 * item has no frame, and a client reads again (`MODULES.md` §11).
 */
import {
  CreateWorkItemRequest,
  UpdateWorkItemRequest,
  WorkItemQuery,
  type ChangedWorkItem,
  type DeletedWorkItem,
  type WorkItemPage,
  type WorkItemRead,
} from '@purlay/types';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { atomicallyIn } from '../../../modules/auth/sessions';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import { updateWorkItem, type WorkItemChange } from '../work-items';
import { itemMadeBefore, makeWorkItem, type AskedItem } from '../item-make';
import { fieldValuesOf } from '../item-fields';
import { labelIdsOf } from '../item-labels';
import { repeatOfItem } from '../item-repeats';
import { isMadeByRepeat } from '../item-trail';
import { workItemOf, workItemPage } from '../list';
import { deleteWorkItem } from '../trash';
import { requireWriter } from '../item-row';
import { RankRoomNeeded, renumberSiblings } from '../rank';
import { idIn, requireItemInUse, requireProjectInUse } from '../write-rule';

// Every statement these routes run is held to the projects module's share of the database by the database they are
// handed (`../budget.ts`, `platform/module-budget.ts`). Who may ask is settled first, by the core's read of
// the membership, outside the share: a person who is not in the workspace must not be able to hold its slots. A write then
// passes the one rule of `../write-rule.ts` (D-371) before its body is read: a guest, and an archived project, are refused
// whatever the body says.

/**
 * `GET /api/workspaces/:workspaceId/work-items?project=&state=&status=&assignee=&parent=&due_from=&due_to=&completed_from=&order=&before=&after=&limit=`
 * — newest first, or in due order.
 */
export const listWorkItems = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<WorkItemPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(
    WorkItemQuery,
    queryOf(new URL(request.url), { numbers: ['limit'], booleans: ['blocked'] }),
  );
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await workItemPage(transaction, context, query),
  );
};

/**
 * `GET /api/workspaces/:workspaceId/work-items/:itemId` — the item as it is now, with the labels it wears (D-439), the values it
 * holds in its project's fields (D-457) and the repeat it belongs to (D-521).
 */
export const getWorkItem = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItemRead> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(async (transaction) => {
    const item = await workItemOf(transaction, context, itemId);
    // A guest is not shown what repeats (`item-repeats.ts`), nor that one of them did.
    const repeat =
      context.guest !== undefined ? undefined : await repeatOfItem(transaction, context, item.id);
    const madeByRepeat =
      context.guest === undefined && (await isMadeByRepeat(transaction, context, item));
    return {
      ...item,
      labelIds: [...(await labelIdsOf(transaction, item.id))],
      fieldValues: await fieldValuesOf(transaction, item.id),
      ...(repeat === undefined ? {} : { repeat }),
      ...(madeByRepeat ? { madeByRepeat } : {}),
    };
  });
};

/** `POST /api/workspaces/:workspaceId/work-items` — the item, or the one its id made before. */
export const postWorkItem = async (
  { auth, database, clock, inbox, permissions }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<AskedItem> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const make = async (): Promise<AskedItem> =>
    await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
      // Before its project is asked for: one archived since is no reason to refuse what was made in it.
      const before = await itemMadeBefore(transaction, context, idIn(body, 'id'));
      if (before === null) await requireProjectInUse(transaction, context, idIn(body, 'projectId'));
      const input = validated(CreateWorkItemRequest, body, IN_CHARACTERS);
      return before ?? (await makeWorkItem(transaction, clock, context, permissions, input, inbox));
    });
  const asked = await withRoomToPlace(database, context, make);
  await inbox.announce(asked.told);
  return asked;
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
  const change = async (): Promise<WorkItemChange> =>
    await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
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
  const { item, told, previousUpdatedBy, labelIds, fieldValues } = await withRoomToPlace(
    database,
    context,
    change,
  );
  await inbox.announce(told);
  return { ...item, labelIds: [...labelIds], fieldValues, previousUpdatedBy };
};

/** How many times a reorder that found no room is run again after its set is renumbered: once is the rule, twice a race. */
const RENUMBER_ATTEMPTS = 2;

/**
 * Runs a write; when its reorder found no key between its neighbours, or a make or a move found none after the last within the
 * bound (`RankRoomNeeded`, design §6.28), renumbers each sibling set in a transaction of its own shape and runs the write again. A
 * set that is still full after that, as other writes keep filling the same gap, is answered as a change made meanwhile: the
 * person reads the order again.
 */
export const withRoomToPlace = async <Write>(
  database: ModuleRouteDependencies<ProjectsDb>['database'],
  context: WorkspaceContext,
  change: () => Promise<Write>,
): Promise<Write> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await change();
    } catch (error) {
      if (!(error instanceof RankRoomNeeded)) throw error;
      if (attempt >= RENUMBER_ATTEMPTS)
        throw new AppError({
          code: 'WORK_ITEM_CHANGED',
          message: 'Somebody changed this order since you read it: read it again.',
        });
      for (const siblings of error.sets)
        await atomicallyOn(database)(async (transaction) => {
          await holdWorkspace(transaction, context.workspaceId);
          await renumberSiblings(transaction, context, siblings);
        });
    }
  }
};

/**
 * `DELETE /api/workspaces/:workspaceId/work-items/:itemId` — the item and those under it in the trash (D-508), with the deletion's id
 * to put them back by; for its creator, or an owner or an admin.
 */
export const removeWorkItem = async (
  { auth, database, clock, permissions, inbox }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<DeletedWorkItem> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { deletionId, subItems, told } = await atomicallyIn(
    database,
    clock,
    sessionId,
    context,
    async (transaction) => {
      await requireItemInUse(transaction, context, itemId);
      return await deleteWorkItem(transaction, clock, context, permissions, itemId, inbox);
    },
  );
  await inbox.announce(told);
  return { deletionId, subItems };
};
