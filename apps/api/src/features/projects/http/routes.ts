/** The routes of projects: the plugin `createApp` uses for this module, at the paths its manifest lists. */
import { Elysia, type AnyElysia } from 'elysia';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import { listProjects, postProjects } from './handlers';

export const projectsRoutes = (context: ModuleRouteDependencies<ProjectsDb>): AnyElysia =>
  new Elysia()
    .get(
      '/api/workspaces/:workspaceId/projects',
      async ({ request, params }) => await listProjects(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/projects', async ({ request, params, body, set }) => {
      const created = await postProjects(context, request, params.workspaceId, body);
      set.status = 201;
      return created;
    });
