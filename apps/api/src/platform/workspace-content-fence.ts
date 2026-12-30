/** A final SQL fence binds a shared access decision to the exact native, policy and factor facts it observed. */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import { capturedCompanySessionProof } from './company-session';
import type { Clock } from './clock';
import { currentRequest } from './logging';
import {
  evaluateWorkspaceAccess,
  type WorkspaceAccessRead,
  type WorkspaceAccessDecision,
} from './workspace-access';
import { readWorkspacePolicyPreviewPage } from './workspace-policy-preview';
import { readWorkspaceAccessFacts, type WorkspaceAccessFacts } from './workspace-access-facts';
import { workspaceAccessRequired } from './workspace-content-access';
import { accountMaySignIn } from './may-sign-in';

const proof: unique symbol = Symbol('WorkspaceContentFence');
const minted = new WeakSet<object>();
export interface WorkspaceContentFence {
  readonly userId: string;
  readonly workspaceId: string;
  readonly predicate: RawBuilder<boolean>;
  readonly [proof]: true;
}

/** What a fence compares a fact with: bound for one session, or a column where the facts of many are a relation. */
type Value = string | null | RawBuilder<string>;
/** Which facts a decision stood on: they say how the fence is written, and the values are bound or read of a row. */
interface FactsKind {
  readonly evidence: boolean;
  readonly assurance: boolean;
  readonly factor: 'workspace' | 'global' | null;
  /** The directory a company session came through, null for one that came through none; undefined for a session of the product's own. */
  readonly companyDirectoryId: string | null | undefined;
}
interface FactsValues<Compared extends Value = Value> {
  readonly sessionId: Exclude<Compared, null>;
  readonly userId: Exclude<Compared, null>;
  readonly deadline: Compared;
  readonly evidenceRevision: Compared;
  readonly authenticationRevision: Compared;
  readonly assuranceEpoch: Compared;
  readonly assurancePolicyRevision: Compared;
  readonly factorId: Compared;
  readonly factorRevision: Compared;
  readonly mfaVerifiedAt: Compared;
}
interface FenceOf {
  readonly workspaceId: string;
  readonly now: Date;
  readonly policy: { readonly epoch: string; readonly revision: string };
}

const kindOf = (facts: WorkspaceAccessFacts): FactsKind => {
  const { session, assurance, policy } = facts;
  const mfa = policy?.mode === 'enforced' && policy.require_mfa;
  return {
    evidence: facts.evidence !== undefined,
    assurance: assurance !== undefined,
    factor:
      !mfa || assurance === undefined
        ? null
        : assurance.factor_scope === 'workspace'
          ? 'workspace'
          : 'global',
    companyDirectoryId:
      session === undefined || session.company_workspace_id === null
        ? undefined
        : session.directory_id,
  };
};

const assuranceValues = (
  assurance: WorkspaceAccessFacts['assurance'],
): Pick<
  FactsValues<string | null>,
  | 'authenticationRevision'
  | 'assuranceEpoch'
  | 'assurancePolicyRevision'
  | 'factorId'
  | 'factorRevision'
  | 'mfaVerifiedAt'
> =>
  assurance === undefined
    ? {
        authenticationRevision: null,
        assuranceEpoch: null,
        assurancePolicyRevision: null,
        factorId: null,
        factorRevision: null,
        mfaVerifiedAt: null,
      }
    : {
        authenticationRevision: assurance.authentication_revision,
        assuranceEpoch: assurance.policy_epoch,
        assurancePolicyRevision: assurance.policy_revision,
        factorId: assurance.factor_id,
        factorRevision: assurance.factor_revision,
        mfaVerifiedAt: assurance.mfa_verified_at?.toISOString() ?? null,
      };

const valuesOf = (
  { sessionId, userId }: { readonly sessionId: string; readonly userId: string },
  deadline: string,
  facts: WorkspaceAccessFacts,
): FactsValues<string | null> => ({
  sessionId,
  userId,
  deadline,
  evidenceRevision: facts.evidence?.revision ?? null,
  ...assuranceValues(facts.assurance),
});

const assuranceFence = (
  { workspaceId, now }: FenceOf,
  kind: FactsKind,
  facts: FactsValues,
): RawBuilder<boolean> => {
  if (!kind.assurance)
    return sql<boolean>`not exists (
      select 1 from workspace_session_assurances as final_assurance
      where final_assurance.workspace_id = ${workspaceId} and final_assurance.session_id = ${facts.sessionId}
      offset 0
    )`;
  const factor =
    kind.factor === 'workspace'
      ? sql<boolean>`exists (
          select 1 from workspace_mfa_factors as final_factor
          where final_factor.workspace_id = ${workspaceId} and final_factor.user_id = ${facts.userId}
            and final_factor.id = ${facts.factorId} and final_factor.revision = ${facts.factorRevision}
            and final_factor.state = 'verified' and final_factor.revoked_at is null
          offset 0
        )`
      : sql<boolean>`exists (
          select 1 from two_factors as final_factor
          where final_factor.user_id = ${facts.userId} and final_factor.id = ${facts.factorId}
            and final_factor.assurance_revision = ${facts.factorRevision} and final_factor.verified
          offset 0
        )`;
  return sql<boolean>`exists (
    select 1 from workspace_session_assurances as final_assurance
    where final_assurance.workspace_id = ${workspaceId} and final_assurance.session_id = ${facts.sessionId}
      and final_assurance.user_id = ${facts.userId}
      and final_assurance.authentication_revision = ${facts.authenticationRevision}
      and final_assurance.policy_epoch = ${facts.assuranceEpoch}
      and final_assurance.policy_revision is not distinct from ${facts.assurancePolicyRevision}::uuid
      and final_assurance.ended_at is null
      and final_assurance.expires_at > greatest(statement_timestamp(), ${now}::timestamptz)
      and ${
        kind.factor === null
          ? sql<boolean>`true`
          : sql<boolean>`(
        final_assurance.factor_scope = ${kind.factor}
        and final_assurance.factor_id = ${facts.factorId}
        and final_assurance.factor_revision = ${facts.factorRevision}
        and final_assurance.mfa_verified_at = ${facts.mfaVerifiedAt}
        and final_assurance.mfa_expires_at > greatest(statement_timestamp(), ${now}::timestamptz)
        and ${factor}
      )`
      }
    offset 0
  )`;
};

/**
 * Whether what a decision stood on stands still, in the statement this is written into. For one session, or for each row of
 * many: there `offset 0` keeps every fact a look by its key for the row. Open to the statement around them they are joined, and
 * a planner that expects one row proves every session once for each of the others.
 */
const factsStand = (of: FenceOf, kind: FactsKind, facts: FactsValues): RawBuilder<boolean> => {
  const { workspaceId, now, policy } = of;
  const primary = kind.evidence
    ? sql<boolean>`exists (select 1 from session_authentication_evidence as final_evidence
        where final_evidence.session_id = ${facts.sessionId} and final_evidence.user_id = ${facts.userId}
          and final_evidence.revision = ${facts.evidenceRevision}
        offset 0)`
    : sql<boolean>`not exists (select 1 from session_authentication_evidence as final_evidence where final_evidence.session_id = ${facts.sessionId} offset 0)`;
  const company = kind.companyDirectoryId !== undefined;
  return sql<boolean>`(
    ${facts.deadline}::timestamptz > greatest(statement_timestamp(), ${now}::timestamptz)
    and exists (select 1 from workspace_access_policies as final_policy
      where final_policy.workspace_id = ${workspaceId} and final_policy.epoch = ${policy.epoch}
        and final_policy.revision = ${policy.revision})
    and exists (
      select 1 from sessions as final_session join users as final_user on final_user.id = final_session.user_id
      where final_session.id = ${facts.sessionId} and final_session.user_id = ${facts.userId}
        and final_session.company_workspace_id is not distinct from ${company ? workspaceId : null}::uuid
        and final_session.revoked_at is null
        and final_session.expires_at > greatest(statement_timestamp(), ${now}::timestamptz)
        and ${accountMaySignIn('final_user')}
      offset 0
    ) and ${
      company
        ? capturedCompanySessionProof(
            facts.sessionId,
            workspaceId,
            facts.userId,
            kind.companyDirectoryId,
          )
        : sql<boolean>`true`
    } and ${primary} and ${assuranceFence(of, kind, facts)}
  )`;
};

type WorkspaceContentInput = Omit<WorkspaceAccessRead, 'workspaceIds'> & {
  readonly workspaceId: string;
};

/** Only actual SQL readers in this module can create a captured native authority. */
const captureWorkspaceSessionAccess = (
  input: WorkspaceContentInput,
  facts: WorkspaceAccessFacts | undefined,
): void => {
  const read = { ...input, workspaceIds: [input.workspaceId] };
  if (facts === undefined) throw workspaceAccessRequired(input.workspaceId);
  const decision = evaluateWorkspaceAccess(read, input.workspaceId, facts);
  if (!decision.allowed) throw workspaceAccessRequired(input.workspaceId);
  if (facts.membership?.epoch === '0') return;
  const session = facts.session;
  const policy = facts.policy;
  const scope = currentRequest();
  const deadline = decision.status.expiresAt;
  if (session === undefined || policy === undefined || deadline === null)
    throw workspaceAccessRequired(input.workspaceId);
  if (scope?.sessionId !== input.sessionId) throw workspaceAccessRequired(input.workspaceId);
  const predicate = sql<boolean>`(
    workspace_members.workspace_id = ${input.workspaceId}
    and workspaces.access_policy_epoch = ${facts.membership?.epoch}
    and ${factsStand({ ...input, policy }, kindOf(facts), valuesOf(input, deadline, facts))}
  )`;
  scope.workspaceFences ??= new Map();
  const fence: WorkspaceContentFence = Object.freeze({
    userId: input.userId,
    workspaceId: input.workspaceId,
    predicate,
    [proof]: true as const,
  });
  minted.add(fence);
  scope.workspaceFences.set(input.workspaceId, fence);
};

export const requireWorkspaceSessionAccess = async (
  executor: Executor,
  input: WorkspaceContentInput,
): Promise<void> => {
  const facts = (
    await readWorkspaceAccessFacts(executor, { ...input, workspaceIds: [input.workspaceId] })
  ).get(input.workspaceId);
  captureWorkspaceSessionAccess(input, facts);
};

export interface WorkspaceContentPermit {
  readonly userId: string;
  readonly decision: WorkspaceAccessDecision;
  /** Installs only this closure's actual native facts in the matching request; final SQL still fences them. */
  readonly capture: (now: Date) => void;
}

/** No public plain-facts constructor: all cohort permits originate in the canonical SQL factual loader. */
export const readWorkspaceContentPermits = async (
  executor: Executor,
  input: {
    readonly workspaceId: string;
    readonly sessionIds: readonly string[];
    readonly now: Date;
    readonly lifetime: WorkspaceAccessRead['lifetime'];
  },
): Promise<ReadonlyMap<string, WorkspaceContentPermit>> => {
  const permits = new Map<string, WorkspaceContentPermit>();
  const page = await readWorkspacePolicyPreviewPage(executor, {
    ...input,
    sessionIds: [...new Set(input.sessionIds)],
  });
  for (const row of page.rows) {
    if (row.sessionId === null) continue;
    const native = {
      sessionId: row.sessionId,
      userId: row.userId,
      workspaceId: input.workspaceId,
      now: input.now,
      lifetime: input.lifetime,
    };
    const decision = evaluateWorkspaceAccess(
      { ...native, workspaceIds: [input.workspaceId] },
      input.workspaceId,
      row.facts,
    );
    const loadedAt = input.now.getTime();
    permits.set(
      row.sessionId,
      Object.freeze({
        userId: row.userId,
        decision,
        capture: (now: Date): void => {
          const scope = currentRequest();
          if (
            !Number.isFinite(now.getTime()) ||
            now.getTime() < loadedAt ||
            scope?.sessionId !== native.sessionId ||
            (scope.companySession !== undefined && scope.companySession.userId !== native.userId)
          )
            throw workspaceAccessRequired(input.workspaceId);
          captureWorkspaceSessionAccess({ ...native, now }, row.facts);
        },
      }),
    );
  }
  return permits;
};

/** This only preserves a previously evaluated decision; it never creates authority or evaluates policy itself. */
export const currentWorkspaceContentFence = (): RawBuilder<boolean> => {
  const fences = [...(currentRequest()?.workspaceFences?.values() ?? [])];
  if (fences.some((fence) => !minted.has(fence)))
    throw new Error('A copied workspace content fence was refused');
  const first = fences[0];
  if (first === undefined) return sql<boolean>`workspaces.access_policy_epoch = 0`;
  return sql<boolean>`(
    workspace_members.user_id <> ${first.userId} or workspaces.access_policy_epoch = 0
    or ${sql.join(
      fences.map((fence) => fence.predicate),
      sql` or `,
    )}
  )`;
};

/** The sessions a statement may take for admitted, to be found in it by `(session, user) in (…)`. */
export type StandingSessions = RawBuilder<unknown>;

/** The facts of many as one relation: each of their values, the column it is and its type. */
const COLUMNS = {
  sessionId: ['session_id', 'uuid'],
  userId: ['user_id', 'uuid'],
  deadline: ['deadline', 'timestamptz'],
  evidenceRevision: ['evidence_revision', 'uuid'],
  authenticationRevision: ['authentication_revision', 'uuid'],
  assuranceEpoch: ['assurance_epoch', 'bigint'],
  assurancePolicyRevision: ['policy_revision', 'uuid'],
  factorId: ['factor_id', 'uuid'],
  factorRevision: ['factor_revision', 'uuid'],
  mfaVerifiedAt: ['mfa_verified_at', 'timestamptz'],
} as const satisfies Record<keyof FactsValues, readonly [name: string, type: string]>;
const FACTS = Object.keys(COLUMNS) as (keyof FactsValues)[];
const columnOf = (fact: keyof FactsValues): RawBuilder<string> =>
  sql.ref<string>(`admitted.${COLUMNS[fact][0]}`);
const COLUMN_VALUES = Object.fromEntries(
  FACTS.map((fact) => [fact, columnOf(fact)]),
) as unknown as FactsValues<RawBuilder<string>>;

/**
 * The sessions the policy of a workspace admits, as a relation for the last statement of a question about many: each is there
 * only while every fact its decision stood on stands in that statement (`factsStand`), the policy and its epoch among them.
 */
export const admittedSessions = async (
  executor: Executor,
  input: {
    readonly workspaceId: string;
    readonly sessionIds: readonly string[];
    readonly clock: Clock;
    readonly lifetime: WorkspaceAccessRead['lifetime'];
  },
): Promise<StandingSessions> => {
  const { workspaceId, clock, lifetime } = input;
  const page = await readWorkspacePolicyPreviewPage(executor, {
    workspaceId,
    sessionIds: [...new Set(input.sessionIds)],
    now: clock.now(),
    lifetime,
  });
  // Decided by the time after the read: one that ran out while it was read is not admitted.
  const now = clock.now();
  const kinds = new Map<string, { readonly number: number; readonly kind: FactsKind }>();
  const admitted = page.rows.flatMap(({ sessionId, userId, facts }) => {
    if (sessionId === null) return [];
    const decision = evaluateWorkspaceAccess(
      { sessionId, userId, workspaceIds: [workspaceId], now, lifetime },
      workspaceId,
      facts,
    );
    const deadline = decision.status.expiresAt;
    if (!decision.allowed || deadline === null || facts.policy === undefined) return [];
    const kind = kindOf(facts);
    const key = JSON.stringify(kind);
    const known = kinds.get(key) ?? { number: kinds.size + 1, kind };
    kinds.set(key, known);
    return [
      {
        kind: known.number,
        policy: facts.policy,
        values: valuesOf({ sessionId, userId }, deadline, facts),
      },
    ];
  });
  const [first] = admitted;
  if (first === undefined) return sql`(select null::uuid, null::uuid where false)`;
  const { policy } = first;
  const stands = [...kinds.values()].map(
    ({ number, kind }) =>
      sql`(admitted.kind = ${number}::int and ${factsStand({ workspaceId, now, policy }, kind, COLUMN_VALUES)})`,
  );
  const facts = FACTS.map(
    (fact) => sql`${admitted.map((one) => one.values[fact])}::${sql.raw(COLUMNS[fact][1])}[]`,
  );
  return sql`(select admitted.session_id, admitted.user_id
    from unnest(${admitted.map((one) => one.kind)}::int[], ${sql.join(facts)})
      as admitted(kind, ${sql.join(FACTS.map((fact) => sql.ref(COLUMNS[fact][0])))})
    where exists (select 1 from workspaces as final_workspace
      where final_workspace.id = ${workspaceId} and final_workspace.access_policy_epoch = ${policy.epoch})
      and (${sql.join(stands, sql` or `)}))`;
};
