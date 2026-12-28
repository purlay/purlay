/**
 * The trash through HTTP (D-508): a project's, that of the items in no project, a deletion put back and one deleted for good. Who may
 * ask is settled by the core's read of the membership, outside the module's share, as every route of projects does; that a guest,
 * and an archived project, are refused is the domain's, which knows the project only from the deletion.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  EmptyTrashQuery,
  TrashQuery,
  type EmptiedTrash,
  type RestoredWorkItem,
  type TrashedItem,
  type TrashPage,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn, snapshotOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { emptyTrash } from '../trash-empty';
import { trashedItem, trashPage } from '../trash-list';
import { purgeDeletion } from '../trash-purge';
import { restoreDeletion } from '../trash-restore';
import { withRoomToPlace } from './handlers';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** `GET …/projects/:projectId/trash`, and `GET …/trash` for the items in no project (`null`). */
const listTrash = async (
  { auth, database, permissions }: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string | null,
): Promise<TrashPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(TrashQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await snapshotOn(database)(
    async (transaction) => await trashPage(transaction, context, permissions, projectId, query),
  );
};

/** `GET …/work-items/:itemId/trash`: where an item that no other read holds is, for whoever opens it by its address. */
const findInTrash = async (
  { auth, database, permissions }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<TrashedItem> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await snapshotOn(database)(
    async (transaction) => await trashedItem(transaction, context, permissions, itemId),
  );
};

/** `DELETE …/projects/:projectId/trash`, and `DELETE …/trash` (`null`): a transaction a batch, each with a live session. */
const emptyAll = async (
  { auth, database, clock, permissions }: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string | null,
): Promise<EmptiedTrash> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const { through } = validated(EmptyTrashQuery, queryOf(new URL(request.url)));
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await emptyTrash(
    async (batch) =>
      await atomicallyOn(database)(async (transaction) => {
        await requireLiveSession(transaction, clock, sessionId);
        return await batch(transaction);
      }),
    clock,
    context,
    permissions,
    { projectId, through },
  );
};

/** A write of the trash: a live session, then the write, in one transaction, run again when its siblings' order had no room. */
const writeTrash = async <Answer>(
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await withRoomToPlace(
    database,
    context,
    async () =>
      await atomicallyOn(database)(async (transaction) => {
        await requireLiveSession(transaction, clock, sessionId);
        return await write(transaction, context);
      }),
  );
};

export const trashRoutes = (dependencies: Dependencies): AnyElysia =>
  new Elysia()
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/trash',
      async ({ request, params }) =>
        await listTrash(dependencies, request, params.workspaceId, params.projectId),
    )
    .get(
      '/api/workspaces/:workspaceId/trash',
      async ({ request, params }) =>
        await listTrash(dependencies, request, params.workspaceId, null),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/trash',
      async ({ request, params }) =>
        await findInTrash(dependencies, request, params.workspaceId, params.itemId),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/trash',
      async ({ request, params }) =>
        await emptyAll(dependencies, request, params.workspaceId, params.projectId),
    )
    .delete(
      '/api/workspaces/:workspaceId/trash',
      async ({ request, params }) =>
        await emptyAll(dependencies, request, params.workspaceId, null),
    )
    .post(
      '/api/workspaces/:workspaceId/trash/:deletionId/restore',
      async ({ request, params }): Promise<RestoredWorkItem> =>
        await writeTrash(
          dependencies,
          request,
          params.workspaceId,
          async (transaction, context) =>
            await restoreDeletion(
              transaction,
              dependencies.clock,
              context,
              dependencies.permissions,
              params.deletionId,
            ),
        ),
    )
    .delete('/api/workspaces/:workspaceId/trash/:deletionId', async ({ request, params, set }) => {
      await writeTrash(dependencies, request, params.workspaceId, async (transaction, context) => {
        await purgeDeletion(
          transaction,
          dependencies.clock,
          context,
          dependencies.permissions,
          params.deletionId,
        );
      });
      set.status = 204;
      return null;
    });
