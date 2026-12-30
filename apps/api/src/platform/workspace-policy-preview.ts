/** Keyset pages of actual native proof candidates; proposals consume the shared access evaluator. */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import { liveJoinedCompanySessionProof } from './company-session';
import { snapshotOn } from './transactions';
import type { WorkspaceAccessFacts, WorkspaceAccessLifetime } from './workspace-access-facts';
import { accountMaySignIn } from './may-sign-in';

export interface WorkspacePolicyPreviewCursor {
  readonly userId: string;
  readonly sessionId: string | null;
}
export interface WorkspacePolicyPreviewRead {
  readonly workspaceId: string;
  readonly after?: WorkspacePolicyPreviewCursor;
  /** How many of an administrative preview; a delivery cohort is read whole, as many as `sessionIds` names. */
  readonly limit?: number;
  readonly now: Date;
  readonly lifetime: WorkspaceAccessLifetime;
  /** Exact durable native candidates for a delivery cohort; absent for administrative previews. */
  readonly sessionIds?: readonly string[];
}
interface WorkspacePolicyPreviewFactRow {
  readonly userId: string;
  readonly displayName: string;
  readonly accessKind: string;
  readonly sessionId: string | null;
  readonly facts: WorkspaceAccessFacts;
}
export interface WorkspacePolicyPreviewFactPage {
  readonly rows: readonly WorkspacePolicyPreviewFactRow[];
  readonly next: WorkspacePolicyPreviewCursor | null;
}
const PREVIEW_PAGE_MAX = 100;
/** One parameter however many ids there are: a cohort is not held to what a statement may bind. */
const oneOf = (column: string, ids: readonly string[]): RawBuilder<boolean> =>
  sql<boolean>`${sql.ref(column)} = any(${ids}::uuid[])`;
const pageLimitOf = ({ limit, sessionIds }: WorkspacePolicyPreviewRead): number => {
  const rows = limit ?? sessionIds?.length ?? PREVIEW_PAGE_MAX;
  const max = sessionIds === undefined ? PREVIEW_PAGE_MAX : Infinity;
  if (!Number.isInteger(rows) || rows < 1 || rows > max)
    throw new Error('Workspace preview page limit must be between 1 and 100');
  return rows;
};
const ZERO = '00000000-0000-0000-0000-000000000000';

/** The administrative caller owns authorization; this read primitive mints no content capability. */
export const readWorkspacePolicyPreviewPage = async (
  executor: Executor,
  input: WorkspacePolicyPreviewRead,
): Promise<WorkspacePolicyPreviewFactPage> => {
  if (input.sessionIds?.length === 0) return { rows: [], next: null };
  const limit = pageLimitOf(input);
  return await snapshotOn(executor)(async (transaction) => {
    let anchors = transaction
      .selectFrom('workspace_members')
      .innerJoin('users', 'users.id', 'workspace_members.user_id')
      .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
      .leftJoin('sessions', (join) =>
        join
          .onRef('sessions.user_id', '=', 'users.id')
          .on('sessions.expires_at', '>', input.now)
          .on('sessions.revoked_at', 'is', null)
          .on((eb) =>
            eb.or([
              eb('sessions.company_workspace_id', 'is', null),
              eb('sessions.company_workspace_id', '=', input.workspaceId),
            ]),
          ),
      )
      .select([
        'users.id as userId',
        'users.display_name as displayName',
        'workspace_members.access_kind as accessKind',
        'workspace_members.guest_since as guestSince',
        'workspace_members.guest_expires_at as guestExpiresAt',
        'workspaces.access_policy_epoch as epoch',
        'sessions.id as sessionId',
      ])
      .where('workspace_members.workspace_id', '=', input.workspaceId)
      .where('workspaces.deleted_at', 'is', null)
      .where('users.deleted_at', 'is', null)
      .where((eb) =>
        eb.or([
          eb('workspace_members.access_kind', '=', 'member'),
          eb.and([
            eb('workspace_members.access_kind', '=', 'guest'),
            eb('workspace_members.guest_since', '<=', input.now),
            eb.or([
              eb('workspace_members.guest_expires_at', 'is', null),
              eb('workspace_members.guest_expires_at', '>', input.now),
            ]),
          ]),
        ]),
      )
      .orderBy('users.id')
      .orderBy('sessions.id')
      .limit(limit + 1);
    if (input.after !== undefined)
      anchors = anchors.where(
        sql<boolean>`(users.id,coalesce(sessions.id,${ZERO}::uuid)) > (${input.after.userId}::uuid,${input.after.sessionId ?? ZERO}::uuid)`,
      );
    if (input.sessionIds !== undefined)
      anchors = anchors.where(oneOf('sessions.id', input.sessionIds));
    const found = await anchors.execute();
    const page = found.slice(0, limit);
    const ids = page.flatMap((row) => (row.sessionId === null ? [] : [row.sessionId]));
    const users = [...new Set(page.map((row) => row.userId))];
    const [policy, sessions, evidence, assurances, factors] = await Promise.all([
      transaction
        .selectFrom('workspace_access_policies')
        .selectAll()
        .where('workspace_id', '=', input.workspaceId)
        .executeTakeFirst(),
      ids.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('sessions')
            .innerJoin('users', 'users.id', 'sessions.user_id')
            .selectAll('sessions')
            .where(oneOf('sessions.id', ids))
            .where(accountMaySignIn())
            .execute(),
      ids.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('session_authentication_evidence')
            .selectAll()
            .where(oneOf('session_id', ids))
            .execute(),
      ids.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('workspace_session_assurances')
            .selectAll()
            .where('workspace_id', '=', input.workspaceId)
            .where(oneOf('session_id', ids))
            .execute(),
      users.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('workspace_mfa_factors')
            .select(['user_id', 'id', 'revision', 'verified_at'])
            .where('workspace_id', '=', input.workspaceId)
            .where(oneOf('user_id', users))
            .where('state', '=', 'verified')
            .where('revoked_at', 'is', null)
            .execute(),
    ]);
    const independentUsers = [
      ...new Set(
        sessions.filter((row) => row.company_workspace_id === null).map((row) => row.user_id),
      ),
    ];
    const companySessions = sessions.filter(
      (row) => row.company_workspace_id === input.workspaceId,
    );
    const companyIds = companySessions.map((row) => row.id);
    const onlyManualCompany = companySessions.every((row) => row.directory_id === null);
    const [global, company] = await Promise.all([
      independentUsers.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('two_factors')
            .select(['user_id', 'id', 'assurance_revision', 'last_assurance_counter'])
            .where(oneOf('user_id', independentUsers))
            .where('verified', '=', true)
            .execute(),
      companyIds.length === 0
        ? Promise.resolve([])
        : transaction
            .selectFrom('workspace_identity_sessions as company_proof')
            .innerJoin(
              'sessions as preview_source',
              'preview_source.id',
              'company_proof.session_id',
            )
            .select([
              'company_proof.session_id',
              'connection_id',
              'authentication_revision',
              'authenticated_at',
              liveJoinedCompanySessionProof(
                input.workspaceId,
                sql.ref<string>('preview_source.user_id'),
                sql.ref<string | null>('preview_source.directory_id'),
                onlyManualCompany ? null : undefined,
              ).as('live'),
            ])
            .where('company_proof.workspace_id', '=', input.workspaceId)
            .where(oneOf('company_proof.session_id', companyIds))
            .execute(),
    ]);
    const bySession = new Map(sessions.map((row) => [row.id, row]));
    const byEvidence = new Map(evidence.map((row) => [row.session_id, row]));
    const byAssurance = new Map(assurances.map((row) => [row.session_id, row]));
    const byFactor = new Map(factors.map((row) => [row.user_id, row]));
    const byGlobal = new Map(global.map((row) => [row.user_id, row]));
    const byCompany = new Map(company.map((row) => [row.session_id, row]));
    const rows = page.map((row) => {
      const session = row.sessionId === null ? undefined : bySession.get(row.sessionId);
      return {
        userId: row.userId,
        displayName: row.displayName,
        accessKind: row.accessKind,
        sessionId: row.sessionId,
        facts: {
          session,
          evidence: row.sessionId === null ? undefined : byEvidence.get(row.sessionId),
          membership: {
            workspaceId: input.workspaceId,
            epoch: row.epoch,
            accessKind: row.accessKind,
            guestSince: row.guestSince,
            guestExpiresAt: row.guestExpiresAt,
          },
          policy,
          assurance: row.sessionId === null ? undefined : byAssurance.get(row.sessionId),
          workspaceFactor: byFactor.get(row.userId),
          globalFactor:
            session?.company_workspace_id === null ? byGlobal.get(row.userId) : undefined,
          companyProof: row.sessionId === null ? undefined : byCompany.get(row.sessionId),
        },
      };
    });
    const last = page.at(-1);
    return {
      rows,
      next:
        found.length > limit && last !== undefined
          ? { userId: last.userId, sessionId: last.sessionId }
          : null,
    };
  });
};
