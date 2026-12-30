/**
 * Who may have a frame of a workspace that asks how people sign in, or of one a company signs people in to (D-266, D-514):
 * asked for every session together, over every way a session stands or does not.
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
import { chatModule } from '../module';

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

/** One frame for each way a live frame is asked about: by the module it is of, and by the channel. */
const framesOf = async (
  workspaceId: string,
): Promise<Readonly<Record<'project' | 'inbox' | 'channel', ServerFrame>>> => {
  const { id: channelId } = await db
    .insertInto('channels')
    .values({ workspace_id: workspaceId, name: aUniqueSlug('open'), type: 'public' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return {
    project: {
      event: 'PROJECT_CHANGED',
      data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
      ts: 1,
    },
    inbox: { event: 'INBOX_UPDATED', data: { workspaceId }, ts: 1 },
    channel: { event: 'PINS_UPDATED', data: { channelId }, ts: 1 },
  };
};

const projectorOf = (database: Executor): WorkspaceFrameProjector =>
  chatModule.frameProjection({ database, clock: systemClock, lifetime }).workspaceFrame;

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

/** Who is told of each frame; the others are refused the workspace, but for those `nothing` names. */
const given = async <Kind extends string>(
  askers: Readonly<Record<Kind, Asker>>,
  workspaceId: string,
  nothing: Readonly<Record<string, readonly Kind[]>> = {},
): Promise<Record<string, readonly string[]>> => {
  const projector = projectorOf(db);
  const told: Record<string, readonly string[]> = {};
  for (const [name, frame] of Object.entries(await framesOf(workspaceId))) {
    const answers = await answered(projector, askers, frame);
    const those = (answer: string): string[] =>
      Object.keys(askers).filter((kind) => answers[kind] === answer);
    expect(those('nothing')).toEqual([...(nothing[name] ?? [])]);
    told[name] = those('told');
  }
  return told;
};
/** The same for each of the frames. */
const all = <Value>(value: Value): Record<'project' | 'inbox' | 'channel', Value> => ({
  project: value,
  inbox: value,
  channel: value,
});

describe('integration: who may have a workspace’s frame under a sign-in policy', () => {
  test('is who the policy admits now, by the modules a guest came for', async () => {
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

    // A public channel is not a guest's to see: they are told nothing, and the workspace stays theirs.
    expect(await given(askers, workspaceId, { channel: ['guest of chat'] })).toEqual({
      project: ['admitted', 'guest of projects', 'server administrator who is a member'],
      inbox: ['admitted', 'guest of chat', 'server administrator who is a member'],
      channel: ['admitted', 'server administrator who is a member'],
    });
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

    expect(await given(askers, workspaceId)).toEqual(all(['second step done']));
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
    expect(await given(askers, workspaceId)).toEqual(all(['company', 'password']));
    // Another workspace's frame is not this session's, and closes nothing of it.
    const elsewhere = await aWorkspace();
    expect(
      await given({ company: company.companySession }, elsewhere, all(['company'] as const)),
    ).toEqual(all([]));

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
    expect(await given(askers, workspaceId)).toEqual(all(['company']));

    await db
      .updateTable('workspace_identity_connections')
      .set({ enabled: false })
      .where('id', '=', company.connection.id)
      .execute();
    expect(await given(askers, workspaceId)).toEqual(all([]));
  });

  test('a company sign-in switched off tells its sessions nothing where no policy asks', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    await db
      .updateTable('workspace_identity_connections')
      .set({ enabled: false })
      .where('id', '=', company.connection.id)
      .execute();
    expect(await given({ company: company.companySession }, workspaceId)).toEqual(all([]));
  });

  test('a company session that has ended is told nothing where no policy asks', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    await setSession(company.companySession, { expires_at: ago(1_000) });
    expect(await given({ company: company.companySession }, workspaceId)).toEqual(all([]));
  });

  test('a company session hears of its own workspace’s channels and people alone, in one statement for all of them', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    const colleague = await aColleague(company);
    const elsewhere = await aWorkspace();
    const stranger = await aMember(elsewhere);
    const [own, other] = await Promise.all(
      [workspaceId, elsewhere].map(async (id) => (await framesOf(id)).channel),
    );
    if (own?.event !== 'PINS_UPDATED' || other?.event !== 'PINS_UPDATED') throw new Error('frames');
    const lost = (...channelIds: string[]): ServerFrame => ({
      event: 'ACCESS_REVOKED',
      data: { channelIds },
      ts: 1,
    });
    const blocked = (userId: string): ServerFrame => ({
      event: 'BLOCKS_UPDATED',
      data: { userId, blocked: true },
      ts: 1,
    });
    const changed = (id: string): ServerFrame => ({
      event: 'WORKSPACE_UPDATED',
      data: { workspaceId: id, accessChanged: true },
      ts: 1,
    });
    const counted = countStatements(db);
    const projector = projectorOf(counted.db);
    /** The one answer the two of them are given, and how many statements it took. */
    const heard = async (frame: ServerFrame): Promise<readonly [unknown, number]> => {
      const before = counted.count();
      const [first, second] = await Promise.all(
        [company.companySession, colleague].map(
          async (asker) => await projector(asker, [], frame, AbortSignal.timeout(10_000)),
        ),
      );
      expect(second).toEqual(first);
      return [first, counted.count() - before];
    };
    const [mine, theirs] = [own.data.channelId, other.data.channelId];
    expect(await heard(lost(mine, theirs))).toEqual([{ frame: lost(mine) }, 1]);
    expect(await heard(lost(theirs))).toEqual([{ frame: undefined }, 1]);
    expect(await heard(blocked(colleague.userId))).toEqual([
      { frame: blocked(colleague.userId) },
      1,
    ]);
    expect(await heard(blocked(stranger.userId))).toEqual([{ frame: undefined }, 1]);
    expect(await heard(changed(workspaceId))).toEqual([{ restart: changed(workspaceId) }, 1]);
    expect(await heard(changed(elsewhere))).toEqual([{ frame: undefined }, 0]);
  });

  /** How many statements each frame takes for all of them; each is told. */
  const statementsFor = async (
    workspaceId: string,
    askers: readonly Asker[],
  ): Promise<readonly number[]> => {
    const counted = countStatements(db);
    const projector = projectorOf(counted.db);
    const counts: number[] = [];
    for (const frame of Object.values(await framesOf(workspaceId))) {
      const before = counted.count();
      const answers = await answered(
        projector,
        Object.fromEntries(askers.map((asker) => [asker.sessionId, asker])),
        frame,
      );
      expect(Object.values(answers)).toEqual(askers.map(() => 'told'));
      counts.push(counted.count() - before);
    }
    return counts;
  };

  test('asks as many statements for a hundred and twenty sessions as for three', async () => {
    const workspaceId = await aWorkspace();
    await enforce(workspaceId);
    const askers: Asker[] = [];
    for (let one = 0; one < 120; one += 1) {
      const asker = await aMember(workspaceId);
      await admit(workspaceId, asker);
      askers.push(asker);
    }
    const three = await statementsFor(workspaceId, askers.slice(0, 3));
    expect(await statementsFor(workspaceId, askers)).toEqual(three);
    // Who they are and that the workspace asks how people sign in, then the facts of their sessions, then all of it again with
    // those facts held to stand.
    expect(three).toEqual([9, 9, 9]);
  }, 60_000);

  test('asks as many statements for more than a hundred company sessions as for one, with a policy and without', async () => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    const askers: Asker[] = [company.companySession];
    while (askers.length < 101) askers.push(await aColleague(company));

    const one = await statementsFor(workspaceId, askers.slice(0, 1));
    expect(await statementsFor(workspaceId, askers)).toEqual(one);
    // Whose company sign-in stands is read where the rest is.
    expect(one).toEqual([1, 1, 1]);

    await enforce(workspaceId, {
      sign_in: 'company',
      allowed_connection_ids: [company.connection.id],
    });
    for (const asker of askers) await admit(workspaceId, asker);
    const governed = await statementsFor(workspaceId, askers.slice(0, 1));
    expect(await statementsFor(workspaceId, askers)).toEqual(governed);
    expect(governed).toEqual([9, 9, 9]);
  }, 60_000);

  /** What may be taken from one while a frame of theirs is being asked about. */
  const TAKEN: Readonly<Record<string, (asker: Asker, workspaceId: string) => Promise<unknown>>> = {
    'their place in the workspace': async ({ userId }) =>
      await db.deleteFrom('workspace_members').where('user_id', '=', userId).execute(),
    'their session': async (asker) => {
      await setSession(asker, { revoked_at: systemClock.now(), expires_at: ago(1_000) });
    },
    'their account': async (asker) => {
      await setUser(asker, { suspended_at: systemClock.now() });
    },
    'the workspace': async (_asker, workspaceId) =>
      await db
        .updateTable('workspaces')
        .set({ deleted_at: systemClock.now() })
        .where('id', '=', workspaceId)
        .execute(),
  };
  /** The same, where a policy admits them. */
  const TAKEN_UNDER_A_POLICY: typeof TAKEN = {
    ...TAKEN,
    'their admission': async (asker) => {
      await setAdmission(asker, { ended_at: systemClock.now(), end_reason: 'source_revoked' });
    },
    'the sign-in they were admitted by': async ({ sessionId }) =>
      await db
        .deleteFrom('session_authentication_evidence')
        .where('session_id', '=', sessionId)
        .execute(),
    'the policy they were admitted by': async (_asker, workspaceId) => {
      await db
        .updateTable('workspaces')
        .set({ access_policy_epoch: '2' })
        .where('id', '=', workspaceId)
        .execute();
    },
    'the policy’s own words': async (_asker, workspaceId) =>
      await db
        .updateTable('workspace_access_policies')
        .set({ revision: crypto.randomUUID() })
        .where('workspace_id', '=', workspaceId)
        .execute(),
  };
  const TAKEN_FROM_A_COMPANY: typeof TAKEN = {
    'their place in the workspace': TAKEN['their place in the workspace']!,
    'their company’s sign-in': async (_asker, workspaceId) =>
      await db
        .updateTable('workspace_identity_connections')
        .set({ enabled: false })
        .where('workspace_id', '=', workspaceId)
        .execute(),
  };

  /**
   * Takes it after each statement of the question in turn, a new person each time: whoever it was taken from before the last
   * statement began is not told, for that one asks for all of it again.
   */
  const takenBeforeTheLast = async (
    aPerson: () => Promise<{ readonly asker: Asker; readonly workspaceId: string }>,
    take: (asker: Asker, workspaceId: string) => Promise<unknown>,
    frameFor: (asker: Asker, workspaceId: string) => Promise<ServerFrame>,
  ): Promise<{ readonly toldBefore: readonly number[]; readonly toldAfter: boolean }> => {
    const toldBefore: number[] = [];
    for (let after = 1; ; after += 1) {
      const { asker, workspaceId } = await aPerson();
      const frame = await frameFor(asker, workspaceId);
      let asked = 0;
      const watched = db.withPlugin({
        transformQuery: (args) => args.node,
        transformResult: async (args) => {
          asked += 1;
          if (asked === after) await take(asker, workspaceId);
          return args.result;
        },
      });
      const { one } = await answered(projectorOf(watched), { one: asker }, frame);
      if (asked <= after) return { toldBefore, toldAfter: one === 'told' };
      if (one === 'told') toldBefore.push(after);
    }
  };
  const governed = async (): Promise<{ asker: Asker; workspaceId: string }> => {
    const workspaceId = await aWorkspace();
    await enforce(workspaceId);
    const asker = await aMember(workspaceId);
    await admit(workspaceId, asker);
    return { asker, workspaceId };
  };
  /** One more of the same company each time, its sign-in in force again. */
  const ofACompany = async (
    policy: boolean,
  ): Promise<() => Promise<{ asker: Asker; workspaceId: string }>> => {
    const company = await signInCompanyNative(db);
    const workspaceId = company.fixture.member.context.workspaceId;
    if (policy)
      await enforce(workspaceId, {
        sign_in: 'company',
        allowed_connection_ids: [company.connection.id],
      });
    return async () => {
      await db
        .updateTable('workspace_identity_connections')
        .set({ enabled: true })
        .where('workspace_id', '=', workspaceId)
        .execute();
      const asker = await aColleague(company);
      if (policy) await admit(workspaceId, asker);
      return { asker, workspaceId };
    };
  };

  /** A frame of a private channel they are in. */
  const aFrameOfTheirChannel = async (
    { userId }: Asker,
    workspaceId: string,
  ): Promise<ServerFrame> => {
    const { id: channelId } = await db
      .insertInto('channels')
      .values({ workspace_id: workspaceId, name: aUniqueSlug('closed'), type: 'private' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('channel_members')
      .values({ channel_id: channelId, user_id: userId })
      .execute();
    return { event: 'PINS_UPDATED', data: { channelId }, ts: 1 };
  };
  const TAKEN_OF_THE_CHANNEL: typeof TAKEN = {
    'their place in the channel': async ({ userId }) =>
      await db.deleteFrom('channel_members').where('user_id', '=', userId).execute(),
    'the channel': async (_asker, workspaceId) =>
      await db
        .updateTable('channels')
        .set({ deleted_at: systemClock.now() })
        .where('workspace_id', '=', workspaceId)
        .execute(),
  };
  test.each(Object.entries(TAKEN_OF_THE_CHANNEL))(
    '%s, taken before the last statement of the question, ends it under a policy',
    async (_what, take) => {
      expect(await takenBeforeTheLast(governed, take, aFrameOfTheirChannel)).toEqual({
        toldBefore: [],
        toldAfter: true,
      });
    },
  );

  for (const kind of ['channel', 'inbox', 'project'] as const) {
    const frameOfKind = async (_asker: Asker, workspaceId: string): Promise<ServerFrame> =>
      (await framesOf(workspaceId))[kind];
    test.each(Object.entries(TAKEN_UNDER_A_POLICY))(
      `%s, taken before the last statement of the question, ends it under a policy: ${kind}`,
      async (_what, take) => {
        expect(await takenBeforeTheLast(governed, take, frameOfKind)).toEqual({
          toldBefore: [],
          toldAfter: true,
        });
      },
    );
    test.each(Object.entries(TAKEN_FROM_A_COMPANY))(
      `%s, taken before the last statement of the question, ends it for a company session: ${kind}`,
      async (_what, take) => {
        for (const policy of [false, true])
          expect(await takenBeforeTheLast(await ofACompany(policy), take, frameOfKind)).toEqual({
            toldBefore: [],
            toldAfter: true,
          });
      },
      30_000,
    );
  }
});
