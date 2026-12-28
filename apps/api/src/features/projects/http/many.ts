/**
 * Many work items in one request, through HTTP (D-511): changed, deleted, and put back from the trash. Each item is answered for on
 * its own, so the request itself is refused only for its shape, for a caller who writes nothing here, and for what no item of it
 * could pass. Who may ask is settled by the core's read of the membership, outside the module's share, and a guest before the
 * body is read, as in every write of projects (D-371); an archived project is an answer about the items in it.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  ChangeWorkItemsRequest,
  DeleteWorkItemsRequest,
  RestoreWorkItemsRequest,
  type ChangedWorkItems,
  type DeletedWorkItems,
  type RestoredWorkItems,
  writeCostOfItems,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import type { WrittenNotice } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import { requireWriter } from '../item-row';
import { changeWorkItems } from '../many/change';
import { deleteWorkItems } from '../many/delete';
import { restoreWorkItems } from '../many/restore';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { withRoomToPlace } from './handlers';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** What a write of many answers, and the notices it wrote, told once it has committed. */
interface Written<Answer> {
  readonly answer: Answer;
  readonly told: readonly WrittenNotice[];
}

/** What a request asks, once its body is checked, and how many items it names. */
interface Asked<Input> {
  readonly input: Input;
  readonly items: number;
}

/**
 * Charged by the items it names, then one transaction with a live session, run again when the siblings' order had no room; then
 * the people are told.
 */
const writeMany = async <Input, Answer>(
  { auth, database, clock, inbox, chargeWrite }: Dependencies,
  request: Request,
  workspaceId: string,
  read: () => Asked<Input>,
  write: (
    transaction: ProjectsTx,
    context: WorkspaceContext,
    input: Input,
  ) => Promise<Written<Answer>>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { input, items } = read();
  await chargeWrite(userId, writeCostOfItems(items));
  const { answer, told } = await withRoomToPlace(
    database,
    context,
    async () =>
      await atomicallyOn(database)(async (transaction) => {
        await requireLiveSession(transaction, clock, sessionId);
        return await write(transaction, context, input);
      }),
  );
  await inbox.announce(told);
  return answer;
};

export const manyItemsRoutes = (dependencies: Dependencies): AnyElysia => {
  const { clock, permissions } = dependencies;
  return new Elysia()
    .post(
      '/api/workspaces/:workspaceId/work-items/changes',
      async ({ request, params, body }): Promise<ChangedWorkItems> =>
        await writeMany(
          dependencies,
          request,
          params.workspaceId,
          () => {
            const input = validated(ChangeWorkItemsRequest, body, IN_CHARACTERS);
            return { input, items: input.changes.length };
          },
          async (transaction, context, input) =>
            await changeWorkItems(transaction, dependencies, context, permissions, input),
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/deletions',
      async ({ request, params, body }): Promise<DeletedWorkItems> =>
        await writeMany(
          dependencies,
          request,
          params.workspaceId,
          () => {
            const input = validated(DeleteWorkItemsRequest, body);
            return { input, items: input.itemIds.length };
          },
          async (transaction, context, input) =>
            await deleteWorkItems(transaction, dependencies, context, permissions, input),
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/trash/restorations',
      async ({ request, params, body }): Promise<RestoredWorkItems> =>
        await writeMany(
          dependencies,
          request,
          params.workspaceId,
          () => {
            const input = validated(RestoreWorkItemsRequest, body);
            return { input, items: input.deletions.length };
          },
          async (transaction, context, input) => ({
            answer: await restoreWorkItems(transaction, clock, context, permissions, input),
            told: [],
          }),
        ),
    );
};
