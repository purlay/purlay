/**
 * The routes of projects (D-364, D-280): the plugin `createApp` uses for this module, at the paths its manifest lists. The
 * statuses are the handlers' own, set here as the application sets any: `201` for a made item, `204` for a deleted one.
 */
import { Elysia, type AnyElysia } from 'elysia';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import { listWorkItems, patchWorkItem, postWorkItem, removeWorkItem } from './handlers';

export const projectsRoutes = (context: ModuleRouteDependencies<ProjectsDb>): AnyElysia =>
  new Elysia()
    .get(
      '/api/workspaces/:workspaceId/work-items',
      async ({ request, params }) => await listWorkItems(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/work-items', async ({ request, params, body, set }) => {
      const item = await postWorkItem(context, request, params.workspaceId, body);
      set.status = 201;
      return item;
    })
    .patch(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params, body }) =>
        await patchWorkItem(context, request, params.workspaceId, params.itemId, body),
    )
    .delete('/api/workspaces/:workspaceId/work-items/:itemId', async ({ request, params, set }) => {
      await removeWorkItem(context, request, params.workspaceId, params.itemId);
      set.status = 204;
      return null;
    });
