import { Elysia, type AnyElysia } from 'elysia';
import {
  readAdministrationWorkspaces,
  writeAdministrationModule,
  writeAdministrationQuota,
} from '../server-administration';
import {
  makeAdministrationWorkspace,
  readAdministrationWorkspace,
  type ServerWorkspaceDependencies,
} from '../server-workspaces';

/** Workspaces in the server administrator's console: the list, one of them, and what is changed of them (D-278, D-567). */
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
