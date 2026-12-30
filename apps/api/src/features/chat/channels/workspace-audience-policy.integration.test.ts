/**
 * Who may have a project's frame where the workspace asks how people sign in (D-514): asked for every session together, and
 * held here to what each is told when asked alone by `workspace-delivery.ts`, over every way a session stands or does not.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { recordPrimaryAuthentication } from '../../../modules/auth/authentication-evidence';
import { NO_SESSION_LIFETIME } from '../../../modules/auth/session-lifetime';
import { workspaceAccessStatus } from '../../../modules/workspaces/security/access';
import { systemClock } from '../../../platform/clock';
import { credentialCipher } from '../../../platform/crypto';
import type { WorkspaceFrameProjector } from '../../../platform/ports/channel-delivery';
import {
  requireWorkspaceSecurityMembership,
  type WorkspaceAccessLifetime,
} from '../../../platform/tenancy';
import { signInCompanyNative } from '../../../testing/company-native-auth';
import { aSession, aSignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';
import { projectFrames } from './workspace-audience';
import { workspaceFrameProjector } from './workspace-delivery';

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** What the server allows a session: what a sign-in policy's decision reads beside the policy's own. */
const LIFETIME: WorkspaceAccessLifetime = { sessionMaxAgeDays: 7, sessionIdleTimeoutHours: 24 };
const lifetime = (): WorkspaceAccessLifetime => LIFETIME;

const ago = (ms: number): Date => new Date(systemClock.now().getTime() - ms);

interface Asker {
  readonly sessionId: string;
  readonly userId: string;
  readonly companyWorkspaceId?: string;
}

const admit = async (workspaceId: string, asker: Asker): Promise<void> => {
  await workspaceAccessStatus(
    {
      database: db,
      clock: systemClock,
      lifetime: () => NO_SESSION_LIFETIME,
      cipher: credentialCipher(Buffer.alloc(32, 7).toString('base64')),
    },
    {
      context: await requireWorkspaceSecurityMembership(db, asker.userId, workspaceId),
      sessionId: asker.sessionId,
    },
  );
};

const enforce = async (
  workspaceId: string,
  policy: { sign_in?: 'company'; allowed_connection_ids?: string[] } = {},
): Promise<void> => {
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
      idle_minutes: 60,
      max_age_hours: 48,
      mfa_max_age_minutes: 60,
      ...policy,
    })
    .execute();
};

const aWorkspace = async (): Promise<string> =>
  (
    await db
      .insertInto('workspaces')
      .values({ name: 'Kurallı', slug: aUniqueSlug('ruled') })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

/** A member signed in with a password, not yet admitted by any policy. */
const aMember = async (
  workspaceId: string | undefined,
  guestModules?: string[],
  signedIn: Date = systemClock.now(),
): Promise<Asker> => {
  const { userId } = await aSignedInUser(db, systemClock, 'kurali');
  if (workspaceId !== undefined)
    await db
      .insertInto('workspace_members')
      .values({
        workspace_id: workspaceId,
        user_id: userId,
        role: 'member',
        ...(guestModules === undefined
          ? {}
          : { access_kind: 'guest', guest_modules: guestModules, guest_since: ago(HOUR_MS) }),
      })
      .execute();
  const { sessionId } = await aSession(db, systemClock, userId);
  await recordPrimaryAuthentication(db, sessionId, userId, {
    method: 'password',
    authenticatedAt: signedIn,
  });
  return { sessionId, userId };
};

/** Another member signed in through the same connection: what the native sign-in stores of one, copied for them. */
const aColleague = async (
  company: Awaited<ReturnType<typeof signInCompanyNative>>,
): Promise<Asker> => {
  const proof = await db
    .selectFrom('workspace_identity_sessions')
    .selectAll()
    .where('session_id', '=', company.companySession.sessionId)
    .executeTakeFirstOrThrow();
  const workspaceId = proof.workspace_id;
  const { userId } = await aMember(workspaceId);
  const { sessionId } = await aSession(db, systemClock, userId, 30, {
    companyWorkspaceId: workspaceId,
  });
  const { id: binding } = await db
    .insertInto('workspace_identity_bindings')
    .values({
      workspace_id: workspaceId,
      user_id: userId,
      connection_id: company.connection.id,
      issuer: company.idp.issuer(),
      subject: userId,
      last_authenticated_at: systemClock.now(),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_identity_sessions')
    .values({ ...proof, session_id: sessionId, binding_reference: binding })
    .execute();
  await recordPrimaryAuthentication(db, sessionId, userId, {
    method: 'company_oidc',
    authenticatedAt: proof.authenticated_at,
    companyWorkspaceId: workspaceId,
    companyConnectionId: company.connection.id,
    companyAuthenticationRevision: proof.authentication_revision,
  });
  return { sessionId, userId, companyWorkspaceId: workspaceId };
};

const setSession = async (
  asker: Asker,
  values: { expires_at?: Date; revoked_at?: Date; created_at?: Date; last_used_at?: Date },
): Promise<void> => {
  await db.updateTable('sessions').set(values).where('id', '=', asker.sessionId).execute();
};

const setAdmission = async (
  asker: Asker,
  values: {
    ended_at?: Date;
    end_reason?: 'source_revoked';
    expires_at?: Date;
    last_used_at?: Date;
    factor_scope?: 'workspace';
    factor_id?: string;
    factor_revision?: string;
    mfa_verified_at?: Date;
    mfa_expires_at?: Date;
  },
): Promise<void> => {
  await db
    .updateTable('workspace_session_assurances')
    .set(values)
    .where('session_id', '=', asker.sessionId)
    .execute();
};

const setUser = async (
  asker: Asker,
  values: { is_server_admin?: boolean; suspended_at?: Date; deleted_at?: Date },
): Promise<void> => {
  await db.updateTable('users').set(values).where('id', '=', asker.userId).execute();
};

const aFrame = (workspaceId: string): ServerFrame => ({
  event: 'PROJECT_CHANGED',
  data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
  ts: 1,
});

/** What each is answered when all ask together: 'told', 'closed' to read again, or 'nothing'. */
const answered = async <Kind extends string>(
  projector: WorkspaceFrameProjector,
  askers: Readonly<Record<Kind, Asker>>,
  frame: ServerFrame,
): Promise<Record<string, 'told' | 'closed' | 'nothing'>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries<Asker>(askers).map(async ([kind, asker]) => {
        const answer = await projector(asker, [], frame, AbortSignal.timeout(10_000));
        const told = 'workspaceId' in answer ? 'closed' : 'frame' in answer && answer.frame;
        return [kind, told === 'closed' ? 'closed' : told === frame ? 'told' : 'nothing'] as const;
      }),
    ),
  );

const bothWays = async <Kind extends string>(
  askers: Readonly<Record<Kind, Asker>>,
  workspaceId: string,
): Promise<readonly string[]> => {
  const oneByOne = workspaceFrameProjector(db, systemClock, lifetime);
  const together = projectFrames(db, systemClock, lifetime, oneByOne);
  const frame = aFrame(workspaceId);
  const answers = await answered(together, askers, frame);
  expect(answers).toEqual(await answered(oneByOne, askers, frame));
  return Object.keys(askers).filter((kind) => answers[kind] === 'told');
};

describe('integration: who may have a project’s frame under a sign-in policy', () => {
  test('asked together is who is given it session by session', async () => {
    const workspaceId = await aWorkspace();
    await enforce(workspaceId);
    const admitted = async (guestModules?: string[], signedIn?: Date): Promise<Asker> => {
      const asker = await aMember(workspaceId, guestModules, signedIn);
      await admit(workspaceId, asker);
      return asker;
    };
    const askers = {
      admitted: await admitted(),
      'guest of projects': await admitted(['projects']),
      'guest of chat': await admitted(['chat']),
      'server administrator who is a member': await admitted(),
      'server administrator who is not': await aMember(undefined),
      'never admitted': await aMember(workspaceId),
      'admission ended': await admitted(),
      'admission ran out': await admitted(),
      'admission unused too long': await admitted(),
      'signed in too long ago for the policy': await admitted(undefined, ago(30 * HOUR_MS)),
      'session ran out': await admitted(),
      'session revoked': await admitted(),
      'session older than the server allows': await admitted(),
      'session idle longer than the server allows': await admitted(),
      'account suspended': await admitted(),
      'account erased': await admitted(),
      removed: await admitted(),
    };
    for (const kind of [
      'server administrator who is a member',
      'server administrator who is not',
    ] as const)
      await setUser(askers[kind], { is_server_admin: true });
    await setAdmission(askers['admission ended'], {
      ended_at: systemClock.now(),
      end_reason: 'source_revoked',
    });
    await setAdmission(askers['admission ran out'], {
      last_used_at: ago(2_000),
      expires_at: ago(1_000),
    });
    await setAdmission(askers['admission unused too long'], { last_used_at: ago(2 * HOUR_MS) });
    // Admitted under 48 hours, which is then made 24.
    await db
      .updateTable('workspace_access_policies')
      .set({ max_age_hours: 24 })
      .where('workspace_id', '=', workspaceId)
      .execute();
    await setSession(askers['session ran out'], { expires_at: ago(1_000) });
    await setSession(askers['session revoked'], { revoked_at: systemClock.now() });
    await setSession(askers['session older than the server allows'], {
      created_at: ago(8 * DAY_MS),
    });
    await setSession(askers['session idle longer than the server allows'], {
      last_used_at: ago(2 * DAY_MS),
    });
    await setUser(askers['account suspended'], { suspended_at: systemClock.now() });
    await setUser(askers['account erased'], { deleted_at: systemClock.now() });
    await db
      .deleteFrom('workspace_members')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', askers.removed.userId)
      .execute();

    expect(await bothWays(askers, workspaceId)).toEqual([
      'admitted',
      'guest of projects',
      'server administrator who is a member',
    ]);
  });

  test('where a second step is asked, only a standing one is told', async () => {
    const workspaceId = await aWorkspace();
    await enforce(workspaceId);
    const stepped = async (ranOutIn: number): Promise<Asker> => {
      const asker = await aMember(workspaceId);
      await admit(workspaceId, asker);
      const factor = await db
        .insertInto('workspace_mfa_factors')
        .values({
          workspace_id: workspaceId,
          user_id: asker.userId,
          secret_encrypted: Buffer.from('sealed fixture'),
          state: 'verified',
          verified_at: systemClock.now(),
        })
        .returning(['id', 'revision'])
        .executeTakeFirstOrThrow();
      await setAdmission(asker, {
        factor_scope: 'workspace',
        factor_id: factor.id,
        factor_revision: factor.revision,
        mfa_verified_at: ago(HOUR_MS / 2),
        mfa_expires_at: new Date(systemClock.now().getTime() + ranOutIn),
      });
      return asker;
    };
    const without = await aMember(workspaceId);
    await admit(workspaceId, without);
    const askers = {
      'second step done': await stepped(HOUR_MS / 4),
      'no second step': without,
      'second step ran out': await stepped(-1_000),
      'factor revoked since': await stepped(HOUR_MS / 4),
    };
    await db
      .updateTable('workspace_mfa_factors')
      .set({ state: 'revoked', revoked_at: systemClock.now() })
      .where('user_id', '=', askers['factor revoked since'].userId)
      .execute();
    await db
      .updateTable('workspace_access_policies')
      .set({ require_mfa: true })
      .where('workspace_id', '=', workspaceId)
      .execute();

    expect(await bothWays(askers, workspaceId)).toEqual(['second step done']);
  });

  test('a company sign-in stands where it is in force, and is the only one a policy that asks it takes', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    const askers = {
      company: company.companySession,
      password: {
        sessionId: company.fixture.member.sessionId,
        userId: company.fixture.member.context.userId,
      },
    };
    expect(await bothWays(askers, workspaceId)).toEqual(['company', 'password']);
    // Another workspace's frame is not this session's, and closes nothing of it.
    const elsewhere = await aWorkspace();
    expect(await bothWays({ company: company.companySession }, elsewhere)).toEqual([]);

    await enforce(workspaceId, {
      sign_in: 'company',
      allowed_connection_ids: [company.connection.id],
    });
    await recordPrimaryAuthentication(db, askers.password.sessionId, askers.password.userId, {
      method: 'password',
      authenticatedAt: systemClock.now(),
    });
    await admit(workspaceId, askers.company);
    await admit(workspaceId, askers.password);
    expect(await bothWays(askers, workspaceId)).toEqual(['company']);

    await db
      .updateTable('workspace_identity_connections')
      .set({ enabled: false })
      .where('id', '=', company.connection.id)
      .execute();
    expect(await bothWays(askers, workspaceId)).toEqual([]);
  });

  test('a company sign-in switched off tells its sessions nothing where no policy asks', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    await db
      .updateTable('workspace_identity_connections')
      .set({ enabled: false })
      .where('id', '=', company.connection.id)
      .execute();
    expect(await bothWays({ company: company.companySession }, workspaceId)).toEqual([]);
  });

  test('a company session that has ended is told nothing where no policy asks', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    await setSession(company.companySession, { expires_at: ago(1_000) });
    expect(await bothWays({ company: company.companySession }, workspaceId)).toEqual([]);
  });

  /** How many statements one ask of all of them takes; each is told. */
  const statementsFor = async (workspaceId: string, askers: readonly Asker[]): Promise<number> => {
    const counted = countStatements(db);
    const together = projectFrames(counted.db, systemClock, lifetime, () =>
      Promise.reject(new Error('a project’s frame is not asked session by session')),
    );
    const answers = await answered(
      together,
      Object.fromEntries(askers.map((asker) => [asker.sessionId, asker])),
      aFrame(workspaceId),
    );
    expect(Object.values(answers)).toEqual(askers.map(() => 'told'));
    return counted.count();
  };

  test('asks as many statements for forty sessions as for three', async () => {
    const workspaceId = await aWorkspace();
    await enforce(workspaceId);
    const askers: Asker[] = [];
    for (let one = 0; one < 40; one += 1) {
      const asker = await aMember(workspaceId);
      await admit(workspaceId, asker);
      askers.push(asker);
    }
    const three = await statementsFor(workspaceId, askers.slice(0, 3));
    expect(await statementsFor(workspaceId, askers)).toBe(three);
    expect(three).toBeLessThan(12);
  }, 60_000);

  test('asks as many statements for a hundred company sessions as for one, with a policy and without', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    const askers: Asker[] = [company.companySession];
    while (askers.length < 100) askers.push(await aColleague(company));

    const one = await statementsFor(workspaceId, askers.slice(0, 1));
    expect(await statementsFor(workspaceId, askers)).toBe(one);
    expect(one).toBe(2);

    await enforce(workspaceId, {
      sign_in: 'company',
      allowed_connection_ids: [company.connection.id],
    });
    for (const asker of askers) await admit(workspaceId, asker);
    const governed = await statementsFor(workspaceId, askers.slice(0, 1));
    expect(await statementsFor(workspaceId, askers)).toBe(governed);
    expect(governed).toBeLessThan(12);
  }, 60_000);
});
