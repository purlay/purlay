/**
 * A workspace whose owner cannot sign in, and the people around it, for the tests of the console's hand-over
 * (`server-workspace-handover*.integration.test.ts`, D-567). The owner is suspended unless a test says otherwise.
 */
import type { Executor } from '@purlay/db';
import type { UserRole } from '@purlay/types';
import { systemClock } from '../platform/clock';
import { aLinkPerson, call, type LinkPerson, type LinkTestServer } from './password-link-server';
import { aUniqueSlug } from './users';

export interface HandoverWorld {
  readonly admin: LinkPerson;
  readonly owner: LinkPerson;
  readonly workspaceId: string;
  readonly slug: string;
}

export const joins = async (
  db: Executor,
  workspaceId: string,
  userId: string,
  role: UserRole = 'member',
): Promise<void> => {
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role })
    .execute();
};

export const aMember = async (
  server: LinkTestServer,
  { workspaceId }: Pick<HandoverWorld, 'workspaceId'>,
  name: string,
  {
    role = 'member',
    ...person
  }: { role?: UserRole; password?: boolean; verified?: boolean; administers?: boolean } = {},
): Promise<LinkPerson> => {
  const member = await aLinkPerson(server, name, person);
  await joins(server.db, workspaceId, member.userId, role);
  return member;
};

export const suspended = async (db: Executor, userId: string, at: Date | null): Promise<void> => {
  await db.updateTable('users').set({ suspended_at: at }).where('id', '=', userId).execute();
};

export const aHandoverWorld = async (
  server: LinkTestServer,
  {
    owner: ownerAs = {},
    ownerSuspended = true,
  }: {
    owner?: { password?: boolean; verified?: boolean };
    ownerSuspended?: boolean;
  } = {},
): Promise<HandoverWorld> => {
  const admin = await aLinkPerson(server, 'ho-admin', { administers: true });
  const slug = aUniqueSlug('ho');
  const { id: workspaceId } = await server.db
    .insertInto('workspaces')
    .values({ name: 'Liman Basım', slug })
    .returning('id')
    .executeTakeFirstOrThrow();
  const owner = await aMember(server, { workspaceId }, 'ho-owner', { role: 'owner', ...ownerAs });
  if (ownerSuspended) await suspended(server.db, owner.userId, systemClock.now());
  return { admin, owner, workspaceId, slug };
};

export const handOver = async (
  server: LinkTestServer,
  { admin, workspaceId }: Pick<HandoverWorld, 'admin' | 'workspaceId'>,
  userId: string,
): Promise<Response> =>
  await call(server, 'POST', `/api/server/workspaces/${workspaceId}/owner`, {
    body: { userId },
    cookie: admin.cookie,
  });

export const roleIn = async (
  db: Executor,
  workspaceId: string,
  userId: string,
): Promise<string | undefined> =>
  (
    await db
      .selectFrom('workspace_members')
      .select('role')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', userId)
      .executeTakeFirst()
  )?.role;

export const handOversOf = async (
  db: Executor,
  workspaceId: string,
): Promise<readonly { actor_user_id: string | null; target_user_id: string | null }[]> =>
  await db
    .selectFrom('server_audit_log')
    .select(['actor_user_id', 'target_user_id'])
    .where('target_workspace_id', '=', workspaceId)
    .where('action', '=', 'server.workspace_handed_over')
    .execute();
