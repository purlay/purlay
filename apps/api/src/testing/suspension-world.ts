/** A workspace, its people and the server's administrator, for the tests of its suspension (D-569). */
import type { Executor } from '@purlay/db';
import type { EntitledFor } from '../platform/entitled-workspaces';
import { aHandoverWorld, aMember, type HandoverWorld } from './handover-world';
import { aLinkPerson, call, type LinkPerson, type LinkTestServer } from './password-link-server';

/** Names a person, as a reason may: nothing but the workspace's own people and the console may read it. */
export const REASON = 'Ayşe Öztürk’ün şikâyeti inceleniyor';

export interface SuspensionWorld extends HandoverWorld {
  readonly member: LinkPerson;
  /** In no workspace. */
  readonly stranger: LinkPerson;
}

export const aSuspensionWorld = async (server: LinkTestServer): Promise<SuspensionWorld> => {
  const world = await aHandoverWorld(server, { ownerSuspended: false });
  return {
    ...world,
    member: await aMember(server, world, 'ws-member'),
    stranger: await aLinkPerson(server, 'ws-stranger'),
  };
};

type Closed = Pick<HandoverWorld, 'admin' | 'workspaceId'>;

export const suspend = async (
  server: LinkTestServer,
  { admin, workspaceId }: Closed,
  reason: unknown = REASON,
): Promise<Response> =>
  await call(server, 'POST', `/api/server/workspaces/${workspaceId}/suspend`, {
    body: { reason },
    cookie: admin.cookie,
  });

export const restore = async (
  server: LinkTestServer,
  { admin, workspaceId }: Closed,
): Promise<Response> =>
  await call(server, 'POST', `/api/server/workspaces/${workspaceId}/restore`, {
    cookie: admin.cookie,
  });

/** The suspension as the row holds it. */
export const suspensionOf = async (
  db: Executor,
  workspaceId: string,
): Promise<{
  suspended_at: Date | null;
  suspended_by: string | null;
  suspension_reason: string | null;
  suspension_lifted_at: Date | null;
}> =>
  await db
    .selectFrom('workspaces')
    .select(['suspended_at', 'suspended_by', 'suspension_reason', 'suspension_lifted_at'])
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();

/** Suspends it in the row alone, for a test of what follows from it. */
export const markSuspended = async (db: Executor, workspaceId: string, at: Date): Promise<void> => {
  await db
    .updateTable('workspaces')
    .set({ suspended_at: at, suspension_reason: REASON })
    .where('id', '=', workspaceId)
    .execute();
};

export const markLifted = async (db: Executor, workspaceId: string, at: Date): Promise<void> => {
  await db
    .updateTable('workspaces')
    .set({
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
      suspension_lifted_at: at,
    })
    .where('id', '=', workspaceId)
    .execute();
};

/** What both trails say of its suspension, in the order of the acts of each. */
export const suspensionTrails = async (
  db: Executor,
  workspaceId: string,
): Promise<{ readonly workspace: readonly unknown[]; readonly server: readonly unknown[] }> => ({
  workspace: await db
    .selectFrom('audit_log')
    .selectAll()
    .where('workspace_id', '=', workspaceId)
    .where('action', 'like', 'workspace.%')
    .orderBy('id')
    .execute(),
  server: await db
    .selectFrom('server_audit_log')
    .selectAll()
    .where('target_workspace_id', '=', workspaceId)
    .orderBy('id')
    .execute(),
});

/**
 * The build's answer to whom a module may act for, with the workspace suspended once it has been listed and before it is
 * visited: what a worker finds that listed just before.
 */
export const suspendedOnceListed =
  (real: EntitledFor, workspaceId: string, at: Date): EntitledFor =>
  (module, database) => {
    const entitled = real(module, database);
    return {
      ...entitled,
      turns: async (after, limit): ReturnType<typeof entitled.turns> => {
        const page = await entitled.turns(after, limit);
        if (page.some((turn) => turn.workspaceId === workspaceId))
          await markSuspended(database, workspaceId, at);
        return page;
      },
    };
  };
