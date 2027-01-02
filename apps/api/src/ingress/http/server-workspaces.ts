/** The console's doors to one workspace (D-567): guard first, then strict parsing. */
import {
  ServerWorkspaceCandidatesQuery,
  ServerWorkspaceCreateRequest,
  ServerWorkspaceOwnerRequest,
  ServerWorkspaceSuspendRequest,
  Uuid,
  type ServerWorkspace,
  type ServerWorkspaceCandidatePage,
} from '@purlay/types';
import { readServerWorkspace } from '../../modules/administration/inventory';
import {
  makeWorkspaceFor,
  type WorkspaceMaking,
} from '../../modules/administration/workspace-creation';
import {
  handOverWorkspace,
  workspaceOwnerCandidates,
} from '../../modules/administration/workspace-handover';
import {
  restoreWorkspace,
  suspendWorkspace,
  type SuspensionDependencies,
} from '../../modules/administration/workspace-suspension';
import { requireServerAdmin } from '../../modules/auth/server-administrator';
import { viewingOf, type ModuleGrantDependencies } from './server-administration';
import { signInServerOf } from './sign-in-server';
import { queryOf, validated } from './validate';

export type ServerWorkspaceDependencies = ModuleGrantDependencies &
  Omit<WorkspaceMaking, 'server'> &
  SuspensionDependencies;

/** `GET /api/server/workspaces/:workspaceId` — one workspace's page in the console. */
export const readAdministrationWorkspace = async (
  deps: ModuleGrantDependencies,
  request: Request,
  workspaceId: string,
): Promise<ServerWorkspace> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, workspaceId);
  return await readServerWorkspace(deps.database, admin, id, viewingOf(deps));
};

/** `GET /api/server/workspaces/:workspaceId/owner-candidates` — whom a workspace nobody can run may be handed to. */
export const readAdministrationOwnerCandidates = async (
  deps: ModuleGrantDependencies,
  request: Request,
  workspaceId: string,
): Promise<ServerWorkspaceCandidatePage> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, workspaceId);
  const query = validated(
    ServerWorkspaceCandidatesQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  return await workspaceOwnerCandidates(deps.database, signInServerOf(deps.auth), admin, id, query);
};

/** `POST /api/server/workspaces/:workspaceId/owner` — the administrator hands it to a member. */
export const handOverAdministrationWorkspace = async (
  deps: ServerWorkspaceDependencies,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<ServerWorkspace> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, workspaceId);
  const { userId } = validated(ServerWorkspaceOwnerRequest, body);
  const { workspace, formerOwnerIds, changed } = await handOverWorkspace(
    { ...deps, server: signInServerOf(deps.auth) },
    admin,
    id,
    userId,
  );
  if (changed) {
    await deps.auth.tellDecision(userId, { to: 'new-owner', workspace });
    for (const formerOwnerId of formerOwnerIds)
      await deps.auth.tellDecision(formerOwnerId, { to: 'former-owner', workspace });
  }
  return await readServerWorkspace(deps.database, admin, id, viewingOf(deps));
};

/** `POST /api/server/workspaces/:workspaceId/suspend` — closed to everybody in it, with a reason they all read (D-569). */
export const suspendAdministrationWorkspace = async (
  deps: ServerWorkspaceDependencies,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<void> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, workspaceId);
  const { reason } = validated(ServerWorkspaceSuspendRequest, body);
  await suspendWorkspace(deps, admin, id, reason.trim());
};

/** `POST /api/server/workspaces/:workspaceId/restore` — opened again, as it was. */
export const restoreAdministrationWorkspace = async (
  deps: ServerWorkspaceDependencies,
  request: Request,
  workspaceId: string,
): Promise<void> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  await restoreWorkspace(deps, admin, validated(Uuid, workspaceId));
};

/** `POST /api/server/workspaces` — the administrator makes a workspace for somebody. */
export const makeAdministrationWorkspace = async (
  deps: ServerWorkspaceDependencies,
  request: Request,
  body: unknown,
): Promise<{ readonly workspace: ServerWorkspace; readonly created: boolean }> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const input = validated(ServerWorkspaceCreateRequest, body);
  const { workspaceId, ownerId, created } = await makeWorkspaceFor(
    { ...deps, server: signInServerOf(deps.auth) },
    admin,
    input,
  );
  if (created) await deps.auth.tellDecision(ownerId, input);
  const workspace = await readServerWorkspace(deps.database, admin, workspaceId, viewingOf(deps));
  return { workspace, created };
};
