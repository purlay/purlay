/**
 * The routes of projects (D-364, D-280): the plugin `createApp` uses for this module, at the paths its manifest lists. The
 * statuses are the handlers' own, set here as the application sets any: `201` for a made item or project, `204` for a deleted one.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { strictJsonBody } from '../../../ingress/http/validate';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import {
  getWorkItem,
  listWorkItems,
  patchWorkItem,
  postWorkItem,
  removeWorkItem,
} from './handlers';
import {
  getFollow,
  listComments,
  patchComment,
  postComment,
  putFollow,
  removeComment,
} from './comments';
import {
  DASHBOARD_CACHE_CONTROL,
  getProjectDashboard,
  getProjectDashboardItems,
} from './dashboard';
import { getProjectEvents } from './events';
import { getProjectOverview } from './overview';
import { getProjectSnapshot, SNAPSHOT_CACHE_CONTROL } from './snapshot';
import {
  getProject,
  listProjects,
  patchProject,
  postProject,
  putProjectStatuses,
  putProjectTypes,
  removeProject,
} from './projects';

export const projectsRoutes = (context: ModuleRouteDependencies<ProjectsDb>): AnyElysia =>
  new Elysia()
    // Every body here is JSON a person wrote: one that is not UTF-8 is refused, not stored with its bytes replaced.
    .onParse(strictJsonBody)
    .get(
      '/api/workspaces/:workspaceId/work-items',
      async ({ request, params }) => await listWorkItems(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/work-items', async ({ request, params, body, set }) => {
      const item = await postWorkItem(context, request, params.workspaceId, body);
      set.status = 201;
      return item;
    })
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params }) =>
        await getWorkItem(context, request, params.workspaceId, params.itemId),
    )
    .patch(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params, body }) =>
        await patchWorkItem(context, request, params.workspaceId, params.itemId, body),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/comments',
      async ({ request, params }) =>
        await listComments(context, request, params.workspaceId, params.itemId),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/comments',
      async ({ request, params, body, set }) => {
        const comment = await postComment(
          context,
          request,
          params.workspaceId,
          params.itemId,
          body,
        );
        set.status = 201;
        return comment;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/work-item-comments/:commentId',
      async ({ request, params, body }) =>
        await patchComment(context, request, params.workspaceId, params.commentId, body),
    )
    .delete(
      '/api/workspaces/:workspaceId/work-item-comments/:commentId',
      async ({ request, params, set }) => {
        await removeComment(context, request, params.workspaceId, params.commentId);
        set.status = 204;
        return null;
      },
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await getFollow(context, request, params.workspaceId, params.itemId),
    )
    .put(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await putFollow(context, request, params.workspaceId, params.itemId, true),
    )
    .delete(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await putFollow(context, request, params.workspaceId, params.itemId, false),
    )
    .delete('/api/workspaces/:workspaceId/work-items/:itemId', async ({ request, params, set }) => {
      await removeWorkItem(context, request, params.workspaceId, params.itemId);
      set.status = 204;
      return null;
    })
    .get(
      '/api/workspaces/:workspaceId/projects',
      async ({ request, params }) => await listProjects(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/projects', async ({ request, params, body, set }) => {
      const project = await postProject(context, request, params.workspaceId, body);
      set.status = 201;
      return project;
    })
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params }) =>
        await getProject(context, request, params.workspaceId, params.projectId),
    )
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/items',
      async ({ request, params, set }) => {
        const answer = await getProjectSnapshot(
          context,
          request,
          params.workspaceId,
          params.projectId,
        );
        set.headers.etag = answer.etag;
        set.headers['cache-control'] = SNAPSHOT_CACHE_CONTROL;
        set.status = answer.status;
        return answer.status === 304 ? null : answer.body;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params, body }) =>
        await patchProject(context, request, params.workspaceId, params.projectId, body),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params, set }) => {
        await removeProject(context, request, params.workspaceId, params.projectId);
        set.status = 204;
        return null;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/types',
      async ({ request, params, body }) =>
        await putProjectTypes(context, request, params.workspaceId, params.projectId, body),
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/statuses',
      async ({ request, params, body }) =>
        await putProjectStatuses(context, request, params.workspaceId, params.projectId, body),
    )
    .get(
      '/api/workspaces/:workspaceId/project-overview',
      async ({ request, params }) => await getProjectOverview(context, request, params.workspaceId),
    )
    .get('/api/workspaces/:workspaceId/project-dashboard', async ({ request, params, set }) => {
      const answer = await getProjectDashboard(context, request, params.workspaceId);
      set.headers.etag = answer.etag;
      set.headers['cache-control'] = DASHBOARD_CACHE_CONTROL;
      set.status = answer.status;
      return answer.status === 304 ? null : answer.body;
    })
    .get(
      '/api/workspaces/:workspaceId/project-dashboard/items',
      async ({ request, params }) =>
        await getProjectDashboardItems(context, request, params.workspaceId),
    )
    .get('/api/workspaces/:workspaceId/project-events', async ({ request, params, set }) => {
      const answer = await getProjectEvents(context, request, params.workspaceId);
      set.headers.etag = answer.etag;
      set.headers['cache-control'] = DASHBOARD_CACHE_CONTROL;
      set.status = answer.status;
      return answer.status === 304 ? null : answer.body;
    });
