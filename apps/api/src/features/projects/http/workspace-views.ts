/**
 * A workspace's own saved views through HTTP (D-547, #2386): `item-views` and what hangs off it. Who may ask is settled by the core's
 * read of the membership, outside the module's share, as every route of projects does; a write then refuses a guest before its body is
 * read (`../write-rule.ts`, D-371). No archived project freezes them: they are of no one project.
 *
 * The list carries an `ETag` of its own content, as a project's views do (`saved-views.ts`): a read on focus is answered `304` while
 * nothing the caller would be sent changed.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  CreateWorkspaceViewRequest,
  ReorderSavedViewsRequest,
  UpdateWorkspaceViewRequest,
} from '@purlay/types';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import { requireWriter } from '../item-row';
import type { ProjectsDb } from '../schema';
import {
  createWorkspaceView,
  deleteWorkspaceView,
  putWorkspaceViewIn,
  reorderWorkspaceViews,
  updateWorkspaceView,
  workspaceViews,
} from '../workspace-views';
import { VIEWS_CACHE_CONTROL, viewsAnswer } from './saved-views';

export const workspaceViewRoutes = ({
  auth,
  database,
  clock,
  permissions,
}: ModuleRouteDependencies<ProjectsDb>): AnyElysia => {
  /** Who writes: a member of the workspace, and no guest. */
  const writer = async (request: Request, workspaceId: string): Promise<WorkspaceContext> => {
    const { userId } = await requireSession(auth, request);
    const context = await requireWorkspaceMembership(database, userId, workspaceId);
    requireWriter(context);
    return context;
  };
  return new Elysia()
    .get(
      '/api/workspaces/:workspaceId/item-views',
      async ({ request, params: { workspaceId }, set }) => {
        const { userId } = await requireSession(auth, request);
        const context = await requireWorkspaceMembership(database, userId, workspaceId);
        const answer = viewsAnswer(request, await workspaceViews(database, context));
        set.headers.etag = answer.etag;
        set.headers['cache-control'] = VIEWS_CACHE_CONTROL;
        set.status = answer.status;
        return answer.status === 304 ? null : answer.body;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/item-views',
      async ({ request, params: { workspaceId }, body, set }) => {
        const context = await writer(request, workspaceId);
        const input = validated(CreateWorkspaceViewRequest, body, IN_CHARACTERS);
        const { view, made } = await createWorkspaceView(database, clock, context, input);
        set.status = made ? 201 : 200;
        return view;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/item-views/order',
      async ({ request, params: { workspaceId }, body }) => {
        const context = await writer(request, workspaceId);
        const input = validated(ReorderSavedViewsRequest, body);
        return await reorderWorkspaceViews(database, clock, context, permissions, input);
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/item-views/:workspaceViewId',
      async ({ request, params: { workspaceId, workspaceViewId }, body }) => {
        const context = await writer(request, workspaceId);
        const input = validated(UpdateWorkspaceViewRequest, body, IN_CHARACTERS);
        return await updateWorkspaceView(
          database,
          clock,
          context,
          permissions,
          workspaceViewId,
          input,
        );
      },
    )
    .delete(
      '/api/workspaces/:workspaceId/item-views/:workspaceViewId',
      async ({ request, params: { workspaceId, workspaceViewId }, set }) => {
        const context = await writer(request, workspaceId);
        await deleteWorkspaceView(database, clock, context, permissions, workspaceViewId);
        set.status = 204;
        return null;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/item-views/:workspaceViewId/shared',
      async ({ request, params: { workspaceId, workspaceViewId } }) => {
        const context = await writer(request, workspaceId);
        return await putWorkspaceViewIn(database, clock, context, workspaceViewId, 'shared');
      },
    )
    .delete(
      '/api/workspaces/:workspaceId/item-views/:workspaceViewId/shared',
      async ({ request, params: { workspaceId, workspaceViewId } }) => {
        const context = await writer(request, workspaceId);
        return await putWorkspaceViewIn(database, clock, context, workspaceViewId, 'personal');
      },
    );
};
