/**
 * Which of several sessions may act in a workspace now, asked together (D-514): one snapshot, and the rules a single session is
 * judged by. Membership and a guest's modules are `membershipReachesModule`'s; where the workspace asks how people sign in, each
 * session is read and decided as for every other frame of the workspace (`readWorkspaceContentPermits`); where it asks nothing,
 * a company sign-in still has to stand.
 */
import { sql, type Executor } from '@purlay/db';
import type { Clock } from './clock';
import { liveCompanySessionProof } from './company-session';
import { membershipReachesModule } from './membership-access';
import { snapshotOn } from './transactions';
import type { WorkspaceAccessDecision } from './workspace-access';
import type { WorkspaceAccessLifetime } from './workspace-access-facts';
import { readWorkspaceContentPermits } from './workspace-content-fence';

export interface AskingSession {
  readonly sessionId: string;
  readonly userId: string;
  /** Set where the person signed in through a company, whose workspace is all the session reaches. */
  readonly companyWorkspaceId?: string;
}

/** An admission whose time ran out while it was read is none: what was read before the clock moved lets nobody in after. */
const stillStands = (decision: WorkspaceAccessDecision, now: Date): boolean =>
  decision.allowed &&
  decision.status.expiresAt !== null &&
  new Date(decision.status.expiresAt).getTime() > now.getTime();

/** The ids of the sessions among `sessions` that are admitted to `module` of the workspace. */
export const readAdmittedSessions = async (
  executor: Executor,
  input: {
    readonly workspaceId: string;
    readonly module: string;
    readonly sessions: readonly AskingSession[];
    readonly clock: Clock;
    /** Read only where the workspace asks how its people sign in. */
    readonly lifetime: () => WorkspaceAccessLifetime;
  },
): Promise<ReadonlySet<string>> => {
  const { workspaceId } = input;
  // A second safeguard, as is each `userId` compared below: who asks is expected to have left these out.
  const sessions = input.sessions.filter(
    (one) => one.companyWorkspaceId === undefined || one.companyWorkspaceId === workspaceId,
  );
  if (sessions.length === 0) return new Set();
  return await snapshotOn(executor)(async (snapshot) => {
    const rows = await snapshot
      .selectFrom('workspaces')
      .leftJoin('workspace_members', (join) =>
        join
          .onRef('workspace_members.workspace_id', '=', 'workspaces.id')
          .on(
            sql<boolean>`workspace_members.user_id = any(${[...new Set(sessions.map((one) => one.userId))]}::uuid[])`,
          )
          .on(membershipReachesModule(input.module)),
      )
      .select(['workspaces.access_policy_epoch', 'workspace_members.user_id'])
      .where('workspaces.id', '=', workspaceId)
      .where('workspaces.deleted_at', 'is', null)
      .execute();
    const members = new Set(rows.map((row) => row.user_id));
    const reaching = sessions.filter((one) => members.has(one.userId));
    if (reaching.length === 0) return new Set<string>();
    if (rows[0]?.access_policy_epoch !== '0') {
      const permits = await readWorkspaceContentPermits(snapshot, {
        workspaceId,
        sessionIds: reaching.map((one) => one.sessionId),
        now: input.clock.now(),
        lifetime: input.lifetime(),
      });
      const now = input.clock.now();
      return new Set(
        reaching.flatMap((one) => {
          const permit = permits.get(one.sessionId);
          return permit?.userId === one.userId && stillStands(permit.decision, now)
            ? [one.sessionId]
            : [];
        }),
      );
    }
    const company = reaching.filter((one) => one.companyWorkspaceId !== undefined);
    const standing =
      company.length === 0
        ? []
        : await snapshot
            .selectFrom('sessions')
            .select(['sessions.id', 'sessions.user_id'])
            .where(sql<boolean>`sessions.id = any(${company.map((one) => one.sessionId)}::uuid[])`)
            .where('sessions.company_workspace_id', '=', workspaceId)
            .where(sql<boolean>`sessions.expires_at > statement_timestamp()`)
            .where(
              liveCompanySessionProof(
                sql.ref<string>('sessions.id'),
                workspaceId,
                sql.ref<string>('sessions.user_id'),
              ),
            )
            .execute();
    const stood = new Map(standing.map((row) => [row.id, row.user_id]));
    return new Set(
      reaching.flatMap((one) =>
        one.companyWorkspaceId === undefined || stood.get(one.sessionId) === one.userId
          ? [one.sessionId]
          : [],
      ),
    );
  });
};
