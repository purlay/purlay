/** The console's doors to one workspace (D-567): guard first, then strict parsing. */
import { ServerWorkspaceCreateRequest, Uuid, type ServerWorkspace } from '@purlay/types';
import { readServerWorkspace } from '../../modules/administration/inventory';
import {
  makeWorkspaceFor,
  type WorkspaceMaking,
} from '../../modules/administration/workspace-creation';
import { requireServerAdmin } from '../../modules/auth/server-administrator';
import type { ModuleGrantDependencies } from './server-administration';
import { validated } from './validate';

export type ServerWorkspaceDependencies = ModuleGrantDependencies & WorkspaceMaking;

/** `GET /api/server/workspaces/:workspaceId` — one workspace's page in the console. */
export const readAdministrationWorkspace = async (
  deps: ModuleGrantDependencies,
  request: Request,
  workspaceId: string,
): Promise<ServerWorkspace> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, workspaceId);
  return await readServerWorkspace(deps.database, admin, id, deps.entitlements, deps.modules);
};

/** `POST /api/server/workspaces` — the administrator makes a workspace for somebody. */
export const makeAdministrationWorkspace = async (
  deps: ServerWorkspaceDependencies,
  request: Request,
  body: unknown,
): Promise<{ readonly workspace: ServerWorkspace; readonly created: boolean }> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const input = validated(ServerWorkspaceCreateRequest, body);
  const { workspaceId, ownerId, created } = await makeWorkspaceFor(deps, admin, input);
  if (created) await deps.auth.tellDecision(ownerId, input);
  const workspace = await readServerWorkspace(
    deps.database,
    admin,
    workspaceId,
    deps.entitlements,
    deps.modules,
  );
  return { workspace, created };
};
