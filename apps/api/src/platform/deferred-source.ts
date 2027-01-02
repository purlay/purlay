/** Persisted native provenance is retained through jobs; background work never borrows an ambient user. */
import { isTransaction, sql, type Executor, type RawBuilder } from '@purlay/db';
import type { Clock } from './clock';
import { companySessionAllowsWorkspace } from './company-session';
import { AppError } from './errors';
import { currentRequest, withinRequest } from './logging';
import type { WorkspaceAccessFacts, WorkspaceAccessLifetime } from './workspace-access-facts';
import { workspaceNativeDeadline } from './workspace-access';
import { readonlyWorkspaceAccess } from './workspace-delivery-access';
import { accountMaySignIn } from './may-sign-in';

export interface DeferredSourceDependencies {
  readonly database: Executor;
  readonly clock: Clock;
  readonly sessionLifetime?: () => WorkspaceAccessLifetime;
}
/**
 * For a listing: no source was kept, or its session is there and nobody revoked it. Whether it may still act is asked where
 * the row is acted on (`withinDeferredSource`).
 */
export const sourceNotEnded = (sessionId: RawBuilder<unknown>): RawBuilder<boolean> =>
  sql<boolean>`(${sessionId} is null
    or exists (select 1 from sessions where sessions.id = ${sessionId} and sessions.revoked_at is null))`;

/**
 * Whether a source that was refused ran out by time alone: its row is still there, nobody ended it, and no company's word
 * stood behind it. A sign-out deletes the row, and so does the hourly sweep of the expired: then nothing tells the two apart,
 * and the answer is no.
 */
export const sourceEndedByTimeAlone = async (
  database: Executor,
  source: { readonly userId: string; readonly sessionId: string | null },
): Promise<boolean> =>
  source.sessionId !== null &&
  (await database
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select('sessions.id')
    .where('sessions.id', '=', source.sessionId)
    .where('sessions.user_id', '=', source.userId)
    .where('sessions.revoked_at', 'is', null)
    .where('sessions.company_workspace_id', 'is', null)
    .where(accountMaySignIn())
    .executeTakeFirst()) !== undefined;

export const withinDeferredSource = async <T>(
  dependencies: DeferredSourceDependencies,
  source: { readonly userId: string; readonly sessionId: string | null },
  work: () => Promise<T>,
): Promise<T> => {
  const ambient = currentRequest();
  let companyWorkspaceId: string | null = null;
  if (source.sessionId !== null) {
    let query = dependencies.database
      .selectFrom('sessions')
      .innerJoin('users', 'users.id', 'sessions.user_id')
      .selectAll('sessions')
      .where('sessions.id', '=', source.sessionId)
      .where('sessions.user_id', '=', source.userId)
      .where('sessions.revoked_at', 'is', null)
      .where(accountMaySignIn())
      .where(companySessionAllowsWorkspace('sessions', sql<string>`sessions.company_workspace_id`));
    if (isTransaction(dependencies.database)) query = query.forShare(['sessions']);
    const session = await query.executeTakeFirst();
    const facts: WorkspaceAccessFacts = {
      session,
      evidence: undefined,
      membership: undefined,
      policy: undefined,
      assurance: undefined,
      workspaceFactor: undefined,
      globalFactor: undefined,
      companyProof: undefined,
    };
    const now = dependencies.clock.now();
    const end = workspaceNativeDeadline(
      {
        sessionId: source.sessionId,
        userId: source.userId,
        workspaceIds: [],
        now,
        lifetime: dependencies.sessionLifetime?.() ?? {
          sessionIdleTimeoutHours: null,
          sessionMaxAgeDays: null,
        },
      },
      facts,
    );
    if (session === undefined || !Number.isFinite(end) || end <= now.getTime())
      throw new AppError({ code: 'UNAUTHENTICATED', message: 'The original job session ended.' });
    companyWorkspaceId = session.company_workspace_id;
  }
  return await withinRequest(
    {
      requestId: `deferred:${crypto.randomUUID()}`,
      startedAt: performance.now(),
      ...(ambient?.module === undefined ? {} : { module: ambient.module }),
      ...(ambient?.signal === undefined ? {} : { signal: ambient.signal }),
      // The workspace's grants as the worker reads them (D-289): a deferred send is held to them as the send it stands for is (D-391).
      ...(ambient?.entitlements === undefined ? {} : { entitlements: ambient.entitlements }),
      ...(source.sessionId === null ? {} : { sessionId: source.sessionId }),
      ...(companyWorkspaceId === null
        ? {}
        : { companySession: { userId: source.userId, workspaceId: companyWorkspaceId } }),
      ...(source.sessionId === null || dependencies.sessionLifetime === undefined
        ? {}
        : {
            workspaceAccess: readonlyWorkspaceAccess(
              { sessionId: source.sessionId, userId: source.userId },
              dependencies.clock,
              dependencies.sessionLifetime,
            ),
          }),
    },
    work,
  );
};
