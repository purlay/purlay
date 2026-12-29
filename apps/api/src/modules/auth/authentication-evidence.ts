/** Immutable primary authentication facts, separate from session issuance and retained MFA updates. */
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { sql, type Executor } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import type { SessionAuthenticationMethod } from '@purlay/types/workspace-security';
import { tokenDigest } from '../../platform/tokens';

export type PrimaryAuthenticationProof =
  | {
      readonly method: Exclude<SessionAuthenticationMethod, 'company_oidc'>;
      readonly authenticatedAt: Date;
    }
  | {
      readonly method: 'company_oidc';
      readonly authenticatedAt: Date;
      readonly companyWorkspaceId: string;
      readonly companyConnectionId: string;
      readonly companyAuthenticationRevision: string;
    };

/**
 * Whether a session's recorded primary authentication happened no more than `windowMs` before `now` (D-356).
 * Unknown — no time recorded — is never recent. A time a little ahead is another node's clock, as the
 * session's issuance is read: only this server writes the time, so nobody can push it forward to gain from it.
 */
export const authenticatedWithin = (
  authenticatedAt: Date | null,
  now: Date,
  windowMs: number,
): boolean => {
  if (authenticatedAt === null) return false;
  const age = now.getTime() - authenticatedAt.getTime();
  return Number.isFinite(age) && age <= windowMs;
};

/** A conflict never upgrades an old unknown session or changes its original authentication. */
export const recordPrimaryAuthentication = async (
  executor: Executor,
  sessionId: string,
  userId: string,
  proof: PrimaryAuthenticationProof,
): Promise<void> => {
  if (!Number.isFinite(proof.authenticatedAt.getTime()))
    throw new Error('Invalid authentication time');
  const inserted = await executor
    .insertInto('session_authentication_evidence')
    .values({
      session_id: sessionId,
      user_id: userId,
      method: proof.method,
      authenticated_at: proof.authenticatedAt,
      ...(proof.method === 'company_oidc'
        ? {
            company_workspace_id: proof.companyWorkspaceId,
            company_connection_id: proof.companyConnectionId,
            company_authentication_revision: proof.companyAuthenticationRevision,
          }
        : {}),
    })
    .onConflict((conflict) => conflict.column('session_id').doNothing())
    .returning('user_id')
    .executeTakeFirst();
  if (inserted !== undefined) return;
  const retained = await executor
    .selectFrom('session_authentication_evidence')
    .select('user_id')
    .where('session_id', '=', sessionId)
    .executeTakeFirst();
  if (retained?.user_id !== userId) throw new Error('Authentication evidence owner changed');
};

/** Retained-session MFA can add its own proof while leaving legacy primary authentication unknown. */
export const retainUnknownAuthentication = async (
  executor: Executor,
  sessionId: string,
  userId: string,
): Promise<void> => {
  await executor
    .insertInto('session_authentication_evidence')
    .values({ session_id: sessionId, user_id: userId })
    .onConflict((conflict) => conflict.column('session_id').doNothing())
    .execute();
};

/** A handoff preserves its original authentication event and MFA times; it never authenticates anew. */
export const copyAuthenticationEvidence = async (
  executor: Executor,
  sourceSessionId: string,
  targetSessionId: string,
  userId: string,
): Promise<void> => {
  await executor
    .insertInto('session_authentication_evidence')
    .columns([
      'session_id',
      'user_id',
      'revision',
      'method',
      'authenticated_at',
      'company_workspace_id',
      'company_connection_id',
      'company_authentication_revision',
      'global_mfa_factor_id',
      'global_mfa_factor_revision',
      'global_mfa_method',
      'global_mfa_counter',
      'global_mfa_verified_at',
    ])
    .expression((expression) =>
      expression
        .selectFrom('session_authentication_evidence')
        .select([
          sql<string>`${targetSessionId}`.as('session_id'),
          'user_id',
          'revision',
          'method',
          'authenticated_at',
          'company_workspace_id',
          'company_connection_id',
          'company_authentication_revision',
          'global_mfa_factor_id',
          'global_mfa_factor_revision',
          'global_mfa_method',
          'global_mfa_counter',
          'global_mfa_verified_at',
        ])
        .where('session_id', '=', sourceSessionId)
        .where('user_id', '=', userId),
    )
    .execute();
};

/** Even ended/expired workspace rows survive handoff, so a new native SID cannot restart idle age. */
export const copyWorkspaceAuthenticationAssurances = async (
  executor: Executor,
  sourceSessionId: string,
  targetSessionId: string,
  userId: string,
  companyWorkspaceId: string | null,
): Promise<void> => {
  await executor
    .insertInto('workspace_session_assurances')
    .columns([
      'workspace_id',
      'session_id',
      'user_id',
      'authentication_revision',
      'policy_revision',
      'policy_epoch',
      'factor_scope',
      'factor_id',
      'factor_revision',
      'mfa_verified_at',
      'mfa_expires_at',
      'last_used_at',
      'expires_at',
      'ended_at',
      'end_reason',
      'created_at',
      'updated_at',
    ])
    .expression((expression) => {
      let source = expression
        .selectFrom('workspace_session_assurances')
        .select([
          'workspace_id',
          sql<string>`${targetSessionId}`.as('session_id'),
          'user_id',
          'authentication_revision',
          'policy_revision',
          'policy_epoch',
          'factor_scope',
          'factor_id',
          'factor_revision',
          'mfa_verified_at',
          'mfa_expires_at',
          'last_used_at',
          'expires_at',
          'ended_at',
          'end_reason',
          'created_at',
          'updated_at',
        ])
        .where('session_id', '=', sourceSessionId)
        .where('user_id', '=', userId);
      if (companyWorkspaceId !== null)
        source = source.where('workspace_id', '=', companyWorkspaceId);
      return source;
    })
    .execute();
};

const primaryChallengeKey = async (identifier: string): Promise<string> =>
  `native-primary-2fa:${await tokenDigest(identifier)}`;

const vouchedFor = {
  /** The identity as `accounts.account_id` keeps it. */
  accountId: Type.String({ minLength: 1 }),
  /** The account's address the provider vouched for, which the identity was matched by. */
  address: Type.String({ minLength: 1 }),
};

/** An outside identity that waits for the account's second step before it is linked (D-506). Never a token. */
export const FirstLink = Type.Union([
  Type.Object({
    provider: Type.Literal('github'),
    ...vouchedFor,
    profile: Type.Object({
      id: Type.Number(),
      login: Type.String(),
      name: Type.Union([Type.String(), Type.Null()]),
      avatarUrl: Type.Union([Type.String(), Type.Null()]),
    }),
  }),
  Type.Object({
    provider: Type.Union([Type.Literal('google'), Type.Literal('oidc')]),
    ...vouchedFor,
  }),
]);
export type FirstLink = Static<typeof FirstLink>;

/** What each provider's sign-in is written as. */
const LINK_METHOD = {
  github: 'github',
  google: 'google',
  oidc: 'server_oidc',
} as const satisfies Record<LinkedProvider, SessionAuthenticationMethod>;

/**
 * What a second step may follow: the password, the link sent to the account's address (D-236, D-504), or a provider's
 * word on an identity that is not linked yet (D-506), which then waits here with it.
 */
export type SecondStepPrimary =
  | {
      readonly method: 'password' | 'email_link';
      readonly authenticatedAt: Date;
      readonly link?: undefined;
    }
  | {
      readonly method: (typeof LINK_METHOD)[LinkedProvider];
      readonly authenticatedAt: Date;
      readonly link: FirstLink;
    };

export const linkProof = (link: FirstLink, authenticatedAt: Date): SecondStepPrimary => ({
  method: LINK_METHOD[link.provider],
  authenticatedAt,
  link,
});

/** The row as it is kept: one kind or the other, and a row of any other shape proves nothing. */
const WaitingProof = Type.Union([
  Type.Object(
    {
      method: Type.Union([Type.Literal('password'), Type.Literal('email_link')]),
      userId: Type.String(),
      authenticatedAt: Type.String(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { link: FirstLink, userId: Type.String(), authenticatedAt: Type.String() },
    { additionalProperties: false },
  ),
]);

const waitingProofOf = (encoded: string | undefined): Static<typeof WaitingProof> | undefined => {
  if (encoded === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(encoded);
    return Value.Check(WaitingProof, value) ? value : undefined;
  } catch {
    return undefined;
  }
};

/** The proof has its own hashed, expiring record, apart from the library's row of the challenge. */
export const rememberSecondFactorPrimary = async (
  executor: Executor,
  identifier: string,
  userId: string,
  primary: SecondStepPrimary,
  expiresAt: Date,
): Promise<void> => {
  await executor
    .insertInto('verifications')
    .values({
      id: crypto.randomUUID(),
      identifier: await primaryChallengeKey(identifier),
      value: JSON.stringify({
        ...(primary.link === undefined ? { method: primary.method } : { link: primary.link }),
        userId,
        authenticatedAt: primary.authenticatedAt.toISOString(),
      } satisfies Static<typeof WaitingProof>),
      expires_at: expiresAt,
    })
    .execute();
};

/** Only successful native second-step session creation spends this proof, in the same transaction. */
export const consumeSecondFactorPrimary = async (
  executor: Executor,
  identifier: string,
  userId: string,
  now: Date,
): Promise<SecondStepPrimary | undefined> => {
  const rows = await executor
    .deleteFrom('verifications')
    .where('identifier', '=', await primaryChallengeKey(identifier))
    .where('expires_at', '>', now)
    .returning('value')
    .execute();
  if (rows.length !== 1) return undefined;
  const waiting = waitingProofOf(rows[0]?.value);
  if (waiting?.userId !== userId) return undefined;
  const authenticatedAt = new Date(waiting.authenticatedAt);
  if (!Number.isFinite(authenticatedAt.getTime())) return undefined;
  return 'link' in waiting
    ? linkProof(waiting.link, authenticatedAt)
    : { method: waiting.method, authenticatedAt };
};

/**
 * Every sign-in of the person that waits for its code, whatever its first step was: forgotten. The library's own row of
 * the challenge stays and opens nothing, since no session is made without this one (`consumeSecondFactorPrimary`).
 */
export const forgetWaitingSteps = async (executor: Executor, userId: string): Promise<void> => {
  await sql`delete from verifications
    where identifier like 'native-primary-2fa:%'
      and case when pg_input_is_valid(value, 'jsonb') then (value::jsonb) ->> 'userId' = ${userId} end`.execute(
    executor,
  );
};

/** The person's identities of one provider that wait for a code: forgotten, so their challenges link nothing (D-507). */
export const forgetWaitingLinks = async (
  executor: Executor,
  userId: string,
  provider: LinkedProvider,
): Promise<void> => {
  await sql`delete from verifications
    where case when identifier like 'native-primary-2fa:%' and pg_input_is_valid(value, 'jsonb')
               then (value::jsonb) ->> 'userId' = ${userId} and (value::jsonb) #>> '{link,provider}' = ${provider} end`.execute(
    executor,
  );
};

/** The identity a challenge holds and the person it waits for, read and left where they are. */
export const waitingLinkOf = async (
  executor: Executor,
  identifier: string,
  now: Date,
): Promise<{ readonly userId: string; readonly link: FirstLink } | undefined> => {
  const row = await executor
    .selectFrom('verifications')
    .select('value')
    .where('identifier', '=', await primaryChallengeKey(identifier))
    .where('expires_at', '>', now)
    .executeTakeFirst();
  const waiting = waitingProofOf(row?.value);
  return waiting !== undefined && 'link' in waiting ? waiting : undefined;
};
