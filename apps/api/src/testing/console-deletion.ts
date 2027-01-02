/**
 * A workspace's deletion asked for and taken back, from the console and from the inside, for the tests of the
 * administrator's deletion (`server-workspace-deletion*.integration.test.ts`, D-570).
 */
import type { Executor } from '@purlay/db';
import type { HandoverWorld } from './handover-world';
import { call, type LinkPerson, type LinkTestServer } from './password-link-server';

/** With letters a Turkish keyboard composes in more than one way, so that the comparison is of the name itself. */
export const DELETED_NAME = 'Çağrı Ekibi';

type Asked = Pick<HandoverWorld, 'workspaceId'>;

export const named = async (db: Executor, { workspaceId }: Asked): Promise<void> => {
  await db
    .updateTable('workspaces')
    .set({ name: DELETED_NAME })
    .where('id', '=', workspaceId)
    .execute();
};

const consolePath = ({ workspaceId }: Asked): string =>
  `/api/server/workspaces/${workspaceId}/deletion`;
const insidePath = ({ workspaceId }: Asked): string => `/api/workspaces/${workspaceId}/deletion`;

export const consoleDeletes = async (
  server: LinkTestServer,
  as: Pick<LinkPerson, 'cookie'>,
  world: Asked,
  confirm: unknown = DELETED_NAME,
): Promise<Response> =>
  await call(server, 'POST', consolePath(world), { body: { confirm }, cookie: as.cookie });

export const consoleTakesBack = async (
  server: LinkTestServer,
  as: Pick<LinkPerson, 'cookie'>,
  world: Asked,
): Promise<Response> => await call(server, 'DELETE', consolePath(world), { cookie: as.cookie });

export const ownerDeletes = async (
  server: LinkTestServer,
  as: Pick<LinkPerson, 'cookie'>,
  world: Asked,
): Promise<Response> =>
  await call(server, 'POST', insidePath(world), {
    body: { confirm: DELETED_NAME },
    cookie: as.cookie,
  });

export const ownerTakesBack = async (
  server: LinkTestServer,
  as: Pick<LinkPerson, 'cookie'>,
  world: Asked,
): Promise<Response> => await call(server, 'DELETE', insidePath(world), { cookie: as.cookie });

/** The deletion as the row holds it. */
export const deletionOf = async (
  db: Executor,
  workspaceId: string,
): Promise<{
  deleted_at: Date | null;
  console_deletion_at: Date | null;
  console_deletion_by: string | null;
}> =>
  await db
    .selectFrom('workspaces')
    .select(['deleted_at', 'console_deletion_at', 'console_deletion_by'])
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();

interface Line {
  readonly action: string;
  readonly actor_user_id: string | null;
}

/** What both trails say of its deletion, each line with what the workspace's own says besides. */
export const deletionTrails = async (
  db: Executor,
  workspaceId: string,
): Promise<{
  readonly workspace: readonly (Line & { readonly metadata: unknown })[];
  readonly server: readonly Line[];
}> => ({
  workspace: await db
    .selectFrom('audit_log')
    .select(['action', 'actor_user_id', 'metadata'])
    .where('workspace_id', '=', workspaceId)
    .where('action', 'like', 'workspace.deletion%')
    .orderBy('id')
    .execute(),
  server: await db
    .selectFrom('server_audit_log')
    .select(['action', 'actor_user_id'])
    .where('target_workspace_id', '=', workspaceId)
    .where('action', 'like', 'server.workspace_deletion%')
    .orderBy('id')
    .execute(),
});
