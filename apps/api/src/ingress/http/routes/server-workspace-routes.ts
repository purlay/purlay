import { Elysia, type AnyElysia } from 'elysia';
import {
  readAdministrationWorkspaces,
  writeAdministrationModule,
  writeAdministrationQuota,
} from '../server-administration';
import {
  cancelAdministrationDeletion,
  handOverAdministrationWorkspace,
  makeAdministrationWorkspace,
  readAdministrationOwnerCandidates,
  readAdministrationWorkspace,
  requestAdministrationDeletion,
  restoreAdministrationWorkspace,
  suspendAdministrationWorkspace,
  type ServerWorkspaceDependencies,
} from '../server-workspaces';

/** Workspaces in the server administrator's console: the list, one of them, and what is changed of them (D-278, D-567, D-569). */
export const serverWorkspaceRoutes = (administration: ServerWorkspaceDependencies): AnyElysia =>
  new Elysia()
    .get(
      '/api/server/workspaces',
      async ({ request }) => await readAdministrationWorkspaces(administration, request),
    )
    .get(
      '/api/server/workspaces/:workspaceId',
      async ({ request, params }) =>
        await readAdministrationWorkspace(administration, request, params.workspaceId),
    )
    .post('/api/server/workspaces', async ({ request, body, set }) => {
      const made = await makeAdministrationWorkspace(administration, request, body);
      set.status = made.created ? 201 : 200;
      return made.workspace;
    })
    .get(
      '/api/server/workspaces/:workspaceId/owner-candidates',
      async ({ request, params }) =>
        await readAdministrationOwnerCandidates(administration, request, params.workspaceId),
    )
    .post(
      '/api/server/workspaces/:workspaceId/owner',
      async ({ request, params, body }) =>
        await handOverAdministrationWorkspace(administration, request, params.workspaceId, body),
    )
    .post('/api/server/workspaces/:workspaceId/suspend', async ({ request, params, body, set }) => {
      await suspendAdministrationWorkspace(administration, request, params.workspaceId, body);
      set.status = 204;
      return '';
    })
    .post('/api/server/workspaces/:workspaceId/restore', async ({ request, params, set }) => {
      await restoreAdministrationWorkspace(administration, request, params.workspaceId);
      set.status = 204;
      return '';
    })
    .post(
      '/api/server/workspaces/:workspaceId/deletion',
      async ({ request, params, body }) =>
        await requestAdministrationDeletion(administration, request, params.workspaceId, body),
    )
    .delete('/api/server/workspaces/:workspaceId/deletion', async ({ request, params, set }) => {
      await cancelAdministrationDeletion(administration, request, params.workspaceId);
      set.status = 204;
      return '';
    })
    .post('/api/server/workspaces/:workspaceId/quota', async ({ request, params, body, set }) => {
      await writeAdministrationQuota(administration, request, params.workspaceId, body);
      set.status = 204;
      return '';
    })
    .post('/api/server/workspaces/:workspaceId/modules', async ({ request, params, body, set }) => {
      await writeAdministrationModule(administration, request, params.workspaceId, body);
      set.status = 204;
      return '';
    });
