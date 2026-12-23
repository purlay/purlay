/** One person in two workspaces, A and B, that each enforce an access policy, signed in by a session both have admitted. */
import type { Transaction } from '@purlay/db';
import { systemClock } from '../platform/clock';
import { credentialCipher } from '../platform/crypto';
import { withinDeferredSource } from '../platform/deferred-source';
import { requireWorkspaceSecurityMembership } from '../platform/tenancy';
import { recordPrimaryAuthentication } from '../modules/auth/authentication-evidence';
import { NO_SESSION_LIFETIME } from '../modules/auth/session-lifetime';
import { workspaceAccessStatus } from '../modules/workspaces/security/access';
import { aMovableClock } from './doubles';
import { aRoom } from './rooms';
import { aSession } from './signed-in';

export const governedWorkspaces = async (
  db: Transaction,
): Promise<{
  readonly db: Transaction;
  readonly a: Awaited<ReturnType<typeof aRoom>>;
  readonly b: Awaited<ReturnType<typeof aRoom>>;
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly userId: string;
  readonly source: Awaited<ReturnType<typeof aSession>>;
  readonly dependencies: {
    readonly database: Transaction;
    readonly clock: ReturnType<typeof aMovableClock>;
    readonly sessionLifetime: () => typeof NO_SESSION_LIFETIME;
  };
  readonly inSource: <T>(work: () => Promise<T>) => Promise<T>;
}> => {
  const a = await aRoom(db, ['source', 'writer']);
  const b = await aRoom(db, ['other']);
  const person = a.members['source'];
  if (person === undefined) throw new Error('Missing source');
  const userId = person.userId;
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: b.workspaceId, user_id: userId, role: 'member' })
    .execute();
  await db
    .insertInto('channel_members')
    .values({ channel_id: b.channelId, user_id: userId })
    .execute();
  const clock = aMovableClock(systemClock.now());
  const source = await aSession(db, clock, userId);
  await recordPrimaryAuthentication(db, source.sessionId, userId, {
    method: 'password',
    authenticatedAt: clock.now(),
  });
  const dependencies = {
    database: db,
    clock,
    sessionLifetime: (): typeof NO_SESSION_LIFETIME => NO_SESSION_LIFETIME,
  };
  for (const workspaceId of [a.workspaceId, b.workspaceId]) {
    await db
      .updateTable('workspaces')
      .set({ access_policy_epoch: '1' })
      .where('id', '=', workspaceId)
      .execute();
    await db
      .insertInto('workspace_access_policies')
      .values({
        workspace_id: workspaceId,
        epoch: '1',
        mode: 'enforced',
        sign_in: 'any',
        require_mfa: false,
        idle_minutes: 15,
        max_age_hours: 1,
        mfa_max_age_minutes: 5,
      })
      .execute();
    const access = await workspaceAccessStatus(
      {
        ...dependencies,
        lifetime: dependencies.sessionLifetime,
        cipher: credentialCipher(Buffer.alloc(32, 7).toString('base64')),
      },
      {
        context: await requireWorkspaceSecurityMembership(db, userId, workspaceId),
        sessionId: source.sessionId,
      },
    );
    if (access.state !== 'allowed') throw new Error(`The session is not admitted: ${access.state}`);
  }
  return {
    db,
    a,
    b,
    clock,
    userId,
    source,
    dependencies,
    inSource: async <T>(work: () => Promise<T>): Promise<T> =>
      await withinDeferredSource(dependencies, { userId, sessionId: source.sessionId }, work),
  };
};
export type GovernedWorkspaces = Awaited<ReturnType<typeof governedWorkspaces>>;

/** The session's admission to A ends; B's stays. */
export const endAccessToA = async (f: GovernedWorkspaces): Promise<void> => {
  await f.db
    .updateTable('workspace_session_assurances')
    .set({ ended_at: f.clock.now(), end_reason: 'source_revoked' })
    .where('workspace_id', '=', f.a.workspaceId)
    .where('session_id', '=', f.source.sessionId)
    .execute();
};

/** When the session was last used in each workspace, as its admission there has it. */
export const activityIn = async (
  f: GovernedWorkspaces,
): Promise<readonly { readonly workspace_id: string; readonly last_used_at: Date }[]> =>
  await f.db
    .selectFrom('workspace_session_assurances')
    .select(['workspace_id', 'last_used_at'])
    .where('session_id', '=', f.source.sessionId)
    .orderBy('workspace_id')
    .execute();
