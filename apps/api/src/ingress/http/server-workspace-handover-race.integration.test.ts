/**
 * What happens beside a hand-over (D-567): an owner who becomes able to sign in between the reading and the
 * writing, a second administrator, and the chosen member removed, made a guest or suspended at that moment.
 * Each concurrent pair runs twenty times; the held ones are made to meet.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  type Transaction,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { holdWorkspacesAlone } from '../../modules/auth/person-locks';
import {
  aHandoverWorld,
  aMember,
  handOver,
  handOversOf,
  joins,
  roleIn,
} from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  waitingFor,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(120_000);

const ROUNDS = 20;

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
let holder: Executor;
let db: Executor;
let server: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  holder = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
  db = pool;
  server = aLinkServer(db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const outcome = async (response: Response): Promise<string> =>
  response.status < 300
    ? 'done'
    : ((await errorOf(response)).details?.reason ?? (await errorOf(response)).code ?? '');

describe('integration: an owner who becomes able to sign in while it is handed over', () => {
  const becomes: readonly [string, (transaction: Transaction, userId: string) => Promise<void>][] =
    [
      [
        'the suspension lifted',
        async (transaction, userId): Promise<void> => {
          await transaction
            .updateTable('users')
            .set({ suspended_at: null })
            .where('id', '=', userId)
            .execute();
        },
      ],
      [
        'a password given to the account',
        async (transaction, userId): Promise<void> => {
          await transaction
            .insertInto('accounts')
            .values({
              user_id: userId,
              provider_id: 'credential',
              account_id: userId,
              password: 'salt:hash',
            })
            .execute();
        },
      ],
    ];

  test.each(becomes)('by %s: the hand-over waits and is refused', async (name, write) => {
    const byPassword = name.startsWith('a password');
    const world = await aHandoverWorld(server, {
      ...(byPassword ? { owner: { password: false, verified: false } } : {}),
      ownerSuspended: !byPassword,
    });
    const next = await aMember(server, world, 'race-next');
    const sent: Promise<Response>[] = [];
    await holder.transaction().execute(async (transaction) => {
      await write(transaction, world.owner.userId);
      sent.push(handOver(server, world, next.userId));
      await waitingFor(db, 1);
    });
    const [response] = await Promise.all(sent);
    expect(response && (await outcome(response))).toBe('owner-can-sign-in');
    expect(await roleIn(db, world.workspaceId, next.userId)).toBe('member');
  });
});

describe('integration: two things at once with a hand-over, twenty times', () => {
  test('two administrators choose two members: one owner more, never two', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const world = await aHandoverWorld(server);
      const other = await aLinkPerson(server, 'race-admin', { administers: true });
      const first = await aMember(server, world, 'race-one');
      const second = await aMember(server, world, 'race-two');
      const answers = await Promise.all([
        handOver(server, world, first.userId),
        handOver(server, { ...world, admin: other }, second.userId),
      ]);
      expect((await Promise.all(answers.map(outcome))).sort()).toEqual([
        'done',
        'owner-can-sign-in',
      ]);
      const roles = [
        await roleIn(db, world.workspaceId, first.userId),
        await roleIn(db, world.workspaceId, second.userId),
      ];
      expect(roles.sort()).toEqual(['member', 'owner']);
      expect(await handOversOf(db, world.workspaceId)).toHaveLength(1);
    }
  });

  test.each([
    ['removed by an admin of the workspace', false],
    ['leaving', true],
  ] as const)('the chosen member %s: never both', async (_, leaves) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const world = await aHandoverWorld(server);
      const keeper = await aMember(server, world, 'race-keeper', { role: 'admin' });
      const next = await aMember(server, world, 'race-gone');
      const [handed, gone] = await Promise.all([
        handOver(server, world, next.userId),
        leaves
          ? call(server, 'DELETE', `/api/workspaces/${world.workspaceId}/membership`, {
              cookie: next.cookie,
            })
          : call(server, 'DELETE', `/api/workspaces/${world.workspaceId}/members/${next.userId}`, {
              cookie: keeper.cookie,
            }),
      ]);
      const role = await roleIn(db, world.workspaceId, next.userId);
      if (handed.status === 200) {
        expect([gone.status >= 400, role]).toEqual([true, 'owner']);
      } else {
        expect([await outcome(handed), gone.status, role]).toEqual([
          'USER_NOT_FOUND',
          204,
          undefined,
        ]);
        expect(await handOversOf(db, world.workspaceId)).toEqual([]);
      }
    }
  });

  test('the chosen member made a guest: refused, or there before the owner’s role', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const world = await aHandoverWorld(server);
      const next = await aMember(server, world, 'race-guest');
      const [handed, guested] = await Promise.all([
        handOver(server, world, next.userId),
        holder.transaction().execute(async (transaction) => {
          await holdWorkspacesAlone(transaction, [world.workspaceId]);
          const { numAffectedRows } = await sql`update workspace_members
            set access_kind = 'guest', guest_since = now(), guest_modules = '{chat}'
            where workspace_id = ${world.workspaceId} and user_id = ${next.userId} and role <> 'owner'`.execute(
            transaction,
          );
          return numAffectedRows === 1n;
        }),
      ]);
      const role = await roleIn(db, world.workspaceId, next.userId);
      expect([await outcome(handed), role]).toEqual(
        guested ? ['guest', 'member'] : ['done', 'owner'],
      );
    }
  });

  test('the chosen member suspended: the owner’s role only where the hand-over was answered', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const world = await aHandoverWorld(server);
      const other = await aLinkPerson(server, 'race-admin', { administers: true });
      const next = await aMember(server, world, 'race-held');
      const [handed, held] = await Promise.all([
        handOver(server, world, next.userId),
        call(server, 'PUT', `/api/server/accounts/${next.userId}/suspension`, {
          cookie: other.cookie,
        }),
      ]);
      expect(held.status).toBe(204);
      const role = await roleIn(db, world.workspaceId, next.userId);
      expect([await outcome(handed), role]).toEqual(
        handed.status === 200 ? ['done', 'owner'] : ['owner-unavailable', 'member'],
      );
    }
  });

  test('a member who joins meanwhile changes nothing of who is chosen', async () => {
    const world = await aHandoverWorld(server);
    const next = await aMember(server, world, 'race-chosen');
    const late = await aLinkPerson(server, 'race-late');
    const [handed] = await Promise.all([
      handOver(server, world, next.userId),
      joins(holder, world.workspaceId, late.userId),
    ]);
    expect(handed.status).toBe(200);
    expect(await roleIn(db, world.workspaceId, late.userId)).toBe('member');
  });
});
