/**
 * The company's proof (`company-session.ts`), planned where the statistics know of nobody: a database restored or filled at once,
 * until it is analysed. Whoever is asked about is found by their key, whatever the planner believes of the tables; held to the
 * rows the plans read, never to a time.
 *
 * On a cloned database: its tables are kept from being analysed, and stay so.
 *
 * @needs-modules chat
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Database,
  type Executor,
} from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { readChannelAudience } from '../features/chat/channels/channel-audience';
import { systemClock } from '../platform/clock';
import { enterRequest, withoutRequest } from '../platform/logging';
import { credentialCipher } from '../platform/crypto';
import {
  readAdmittedSessions,
  requireWorkspaceMembership,
  requireWorkspaceSecurityMembership,
} from '../platform/tenancy';
import { readWorkspacePolicyPreviewPage } from '../platform/workspace-policy-preview';
import { startLivenessSweep } from '../realtime/liveness';
import { aRecordingLogger } from '../testing/doubles';
import { mostRowsReadByANode } from '../testing/plan';
import { countStatements } from '../testing/statement-counter';
import { rowsKnownOf } from '../testing/planner-statistics';
import { recordPrimaryAuthentication } from '../modules/auth/authentication-evidence';
import { readSessionAuthority } from '../modules/auth/company-sessions';
import { NO_SESSION_LIFETIME } from '../modules/auth/session-lifetime';
import { workspaceAccessStatus } from '../modules/workspaces/security/access';
import {
  originOf,
  throughADirectory,
  type DirectoryOrigin,
  type Origin,
} from '../modules/workspaces/security/company-proof.testing';
import {
  companyWorkspaceMfaActor,
  workspaceMfaFixture,
} from '../modules/workspaces/security/mfa.testing';

/** People signed in by each of the two ways, besides the one they are copied from. */
const PEOPLE = 10_000;

/** The sessions asked about together: the most a page of the preview holds. */
const TOGETHER = 100;

/** A few sessions, and ten times as many: what a frame costs is held at both. */
const FEW = 12;
const MANY = 120;

/** More than any table here holds, and less than two of the large ones: the two ways, and whom they were copied from. */
const ONCE_THROUGH = 2 * PEOPLE + 100;

/** What a node may read for each session asked about: a row found by its key, or by two keys whose finds are put together. */
const ROWS_A_SESSION = 2;

/** The statements that carry the proof: what else a page of the preview reads is not its. */
const asksTheProof = (text: string): boolean => text.includes('company_origin');

/** The last statement of a frame's question, which asks again for what the sessions were admitted by. */
const isTheLast = (text: string): boolean => text.includes('as admitted(');

const TABLES = [
  'users',
  'workspace_members',
  'sessions',
  'workspace_identity_bindings',
  'workspace_identity_sessions',
  'workspace_admission_controls',
  'workspace_access_sources',
  'workspace_directory_scim_users',
  'workspace_directory_identity_links',
] as const satisfies readonly (keyof Database)[];

let clone: ClonedDatabase;
let workspace: string;
let channel: string;
let ways: Readonly<Record<'by hand' | 'through a directory', Origin & Partial<DirectoryOrigin>>>;

/** The id of the `n`th copy of the row `original`. */
const copyId = (original: string): ReturnType<typeof sql> =>
  sql`md5(${original}::text || n.n)::uuid`;

/** Everyone who stands as `origin` does, each with an account, a membership and a session of their own. */
const grown = async (origin: Origin & Partial<DirectoryOrigin>): Promise<void> => {
  const { person, session, binding, source, resource } = origin;
  const own = (column: string, original: string): ReturnType<typeof sql> =>
    sql`jsonb_build_object(${column}::text, ${copyId(original)})`;
  const text = (...columns: readonly string[]): ReturnType<typeof sql> =>
    sql.join(
      columns.map(
        (column) => sql`jsonb_build_object(${column}::text, md5(${person}::text || n.n))`,
      ),
      sql` || `,
    );
  const copies: readonly (readonly [
    (typeof TABLES)[number],
    string,
    string,
    ReturnType<typeof sql>,
  ])[] = [
    ['users', 'id', person, sql`${own('id', person)} || ${text('username', 'email')}`],
    [
      'workspace_members',
      'user_id',
      person,
      sql`${own('id', person)} || ${own('user_id', person)}`,
    ],
    [
      'sessions',
      'id',
      session,
      sql`${own('id', session)} || ${own('user_id', person)} || ${text('token_hash')}`,
    ],
    [
      'workspace_identity_bindings',
      'id',
      binding,
      sql`${own('id', binding)} || ${own('user_id', person)} || ${text('subject')}`,
    ],
    [
      'workspace_identity_sessions',
      'session_id',
      session,
      sql`${own('session_id', session)} || ${own('binding_reference', binding)} ${
        source === undefined || resource === undefined
          ? sql``
          : sql`|| ${own('source_id', source)} || ${own('directory_link_reference', resource)}`
      }`,
    ],
    ...(source === undefined || resource === undefined
      ? []
      : ([
          ['workspace_admission_controls', 'user_id', person, own('user_id', person)],
          [
            'workspace_access_sources',
            'id',
            source,
            sql`${own('id', source)} || ${own('user_id', person)} || ${own('directory_link_reference', resource)}`,
          ],
          [
            'workspace_directory_scim_users',
            'id',
            resource,
            sql`${own('id', resource)} || ${own('user_id', person)}
              || ${text('connection_user_key', 'user_name_key', 'external_id', 'external_id_key', 'order_key')}`,
          ],
          [
            'workspace_directory_identity_links',
            'user_id',
            person,
            sql`${own('id', person)} || ${own('user_id', person)} || ${text('external_id')}`,
          ],
        ] as const)),
  ];
  await clone.db.transaction().execute(async (transaction) => {
    await sql`set local session_replication_role = replica`.execute(transaction);
    for (const [table, key, original, differing] of copies)
      await sql`insert into ${sql.table(table)}
        select copy.* from ${sql.table(table)} as original
        cross join generate_series(1, ${PEOPLE}::int) as n(n)
        cross join lateral jsonb_populate_record(original, ${differing}) as copy
        where original.${sql.ref(key)} = ${original}`.execute(transaction);
  });
};

beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
  for (const table of TABLES)
    await sql`alter table ${sql.table(table)} set (autovacuum_enabled = false)`.execute(clone.db);
  const fixture = await workspaceMfaFixture(clone.db);
  const dependencies = { ...fixture.dependencies, clock: systemClock };
  const manual = await companyWorkspaceMfaActor(dependencies, fixture.actor);
  const provisioned = await companyWorkspaceMfaActor(dependencies, fixture.member);
  workspace = fixture.actor.context.workspaceId;
  ({ id: channel } = await clone.db
    .insertInto('channels')
    .values({ workspace_id: workspace, name: 'herkes', type: 'public' })
    .returning('id')
    .executeTakeFirstOrThrow());
  ways = {
    'by hand': await originOf(clone.db, manual.actor.sessionId),
    'through a directory': await throughADirectory(
      clone.db,
      workspace,
      await originOf(clone.db, provisioned.actor.sessionId),
    ),
  };
  for (const origin of Object.values(ways)) await grown(origin);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface Asking {
  readonly sessionId: string;
  readonly userId: string;
}

/** The first copies of `origin`, by the ids they were given. */
const copiesOf = async (
  { session, person }: Origin,
  count = TOGETHER,
): Promise<readonly Asking[]> => {
  const { rows } =
    await sql<Asking>`select ${copyId(session)} as "sessionId", ${copyId(person)} as "userId"
    from generate_series(1, ${count}::int) as n(n)`.execute(clone.db);
  return rows;
};

/** Every one of `asking` is told of a frame of the channel, asked for together. */
const toldOfTheChannel = async (db: Executor, asking: readonly Asking[]): Promise<void> => {
  const frame: ServerFrame = { event: 'PINS_UPDATED', data: { channelId: channel }, ts: 1 };
  const answers = await readChannelAudience(
    db,
    systemClock,
    () => NO_SESSION_LIFETIME,
    channel,
    asking.map((one) => ({
      session: { ...one, companyWorkspaceId: workspace },
      frame,
      scope: undefined,
    })),
  );
  expect(answers).toEqual(asking.map(() => ({ frame })));
};

/** Has the policy of the workspace admit copies of `origin`, each by the company sign-in it was copied with. */
const admitCopies = async (origin: Origin): Promise<void> => {
  const proof = await clone.db
    .selectFrom('workspace_identity_sessions')
    .selectAll()
    .where('session_id', '=', origin.session)
    .executeTakeFirstOrThrow();
  for (const { sessionId, userId } of await copiesOf(origin, MANY)) {
    await recordPrimaryAuthentication(clone.db, sessionId, userId, {
      method: 'company_oidc',
      authenticatedAt: proof.authenticated_at,
      companyWorkspaceId: workspace,
      companyConnectionId: proof.connection_id,
      companyAuthenticationRevision: proof.authentication_revision,
    });
    await workspaceAccessStatus(
      {
        database: clone.db,
        clock: systemClock,
        lifetime: () => NO_SESSION_LIFETIME,
        cipher: credentialCipher(Buffer.alloc(32, 7).toString('base64')),
      },
      {
        context: await requireWorkspaceSecurityMembership(clone.db, userId, workspace),
        sessionId,
      },
    );
  }
};

type Read = (db: Executor, origin: Origin & Partial<DirectoryOrigin>) => Promise<unknown>;

/** Each answers for whoever it asks about, so that no plan is held to rows it never came to. */
const OF_ONE: Readonly<Record<string, Read>> = {
  'the session’s own': async (db, { session, person }) => {
    const authority = await readSessionAuthority(db, session, person);
    expect(authority?.companyWorkspaceId).toBe(workspace);
  },
  'the membership’s guard': async (db, { session, person, id }) => {
    await withoutRequest(async () => {
      enterRequest({
        requestId: 'plan',
        startedAt: 0,
        sessionId: session,
        companySession: { userId: person, workspaceId: workspace, directoryId: id ?? null },
      });
      expect((await requireWorkspaceMembership(db, person, workspace)).userId).toBe(person);
    });
  },
};
const OF_MANY: Readonly<Record<string, Read>> = {
  'the sweep of the open sockets': async (db, origin) => {
    const asking = await copiesOf(origin);
    const ended: string[] = [];
    await startLivenessSweep({
      database: db,
      clock: systemClock,
      log: aRecordingLogger().log,
      source: {
        sessions: () => asking.map(({ sessionId }) => ({ socketId: sessionId, sessionId })),
        end: (socketId) => void ended.push(socketId),
        lifetime: () => NO_SESSION_LIFETIME,
        // With the second step required, so that what it reads is held to the same rows.
        signInPolicy: () => ({ requireTwoFactor: true, passwordSignIn: true }),
        holdBack: (socketId) => void ended.push(socketId),
      },
    }).tick();
    expect(ended).toEqual([]);
  },
  'who is told of a workspace’s frame': async (db, origin) => {
    const asking = await copiesOf(origin);
    const admitted = await readAdmittedSessions(db, {
      workspaceId: workspace,
      module: 'chat',
      sessions: asking.map((one) => ({ ...one, companyWorkspaceId: workspace })),
      clock: systemClock,
      lifetime: () => NO_SESSION_LIFETIME,
    });
    expect(admitted.size).toBe(TOGETHER);
  },
  'who is told of a channel’s frame': async (db, origin) => {
    await toldOfTheChannel(db, await copiesOf(origin));
  },
  'a page of the policy’s preview': async (db, origin) => {
    const asking = await copiesOf(origin);
    const page = await readWorkspacePolicyPreviewPage(db, {
      workspaceId: workspace,
      sessionIds: asking.map(({ sessionId }) => sessionId),
      limit: TOGETHER,
      now: systemClock.now(),
      lifetime: NO_SESSION_LIFETIME,
    });
    expect(page.rows.filter((row) => row.facts.companyProof?.live === true)).toHaveLength(TOGETHER);
  },
};

const CASES = Object.entries({ ...OF_ONE, ...OF_MANY }).flatMap(([name, read]) =>
  (['by hand', 'through a directory'] as const).map((way) => ({
    name,
    way,
    read,
    asked: name in OF_ONE ? 1 : TOGETHER,
  })),
);

describe('integration: a company’s proof, where the statistics know of nobody', () => {
  test('nobody has counted the people', async () => {
    for (const table of TABLES) expect(await rowsKnownOf(clone.db, table)).toBeLessThanOrEqual(0);
  });

  test.each(CASES)('$name, $way: nobody else is read', async ({ way, read, asked }) => {
    const most = await mostRowsReadByANode(
      clone.db,
      async (db) => await read(db, ways[way]),
      asksTheProof,
    );
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(asked * ROWS_A_SESSION);
  });

  /** Last, for the workspace asks how people sign in from here on. */
  describe('under a sign-in policy', () => {
    beforeAll(async () => {
      await clone.db
        .updateTable('workspaces')
        .set({ access_policy_epoch: '1' })
        .where('id', '=', workspace)
        .execute();
      await clone.db
        .insertInto('workspace_access_policies')
        .values({
          workspace_id: workspace,
          epoch: '1',
          mode: 'enforced',
          sign_in: 'any',
          require_mfa: false,
          idle_minutes: 60,
          max_age_hours: 48,
          mfa_max_age_minutes: 60,
        })
        .execute();
      for (const origin of Object.values(ways)) await admitCopies(origin);
    }, CLONE_HOOK_MS);

    test.each(['by hand', 'through a directory'] as const)(
      'who is told of a channel’s frame, %s: ten times the sessions are ten times the rows, and no statement more',
      async (way) => {
        const costOf = async (
          count: number,
        ): Promise<{ statements: number; last: number; before: number }> => {
          const asking = await copiesOf(ways[way], count);
          const counted = countStatements(clone.db);
          await toldOfTheChannel(counted.db, asking);
          const rowsOf = async (held: (text: string) => boolean): Promise<number> =>
            await mostRowsReadByANode(
              clone.db,
              async (db) => {
                await toldOfTheChannel(db, asking);
              },
              held,
            );
          return {
            statements: counted.count(),
            last: await rowsOf(isTheLast),
            before: await rowsOf((text) => !isTheLast(text)),
          };
        };
        const few = await costOf(FEW);
        const many = await costOf(MANY);
        expect(many.statements).toBe(few.statements);
        expect(few.last).toBeGreaterThan(0);
        expect(few.last).toBeLessThanOrEqual(FEW * ROWS_A_SESSION);
        expect(many.last).toBeLessThanOrEqual(MANY * ROWS_A_SESSION);
        // Nobody has counted the tables, so one may be read whole; read again for each session, it would be a hundred times that.
        for (const { before } of [few, many]) expect(before).toBeLessThanOrEqual(ONCE_THROUGH);
      },
    );
  });
});
