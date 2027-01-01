/**
 * Who counts as able to sign in is one answer (D-567): the console's page of a workspace, the users page, the rule that
 * the last owner stays and a workspace made for somebody. An account nothing signs in to counts for none of them.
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
import { systemClock } from '../../platform/clock';
import {
  aHandoverWorld,
  aMember,
  roleIn,
  suspended,
  type HandoverWorld,
} from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aUniqueSlug } from '../../testing/users';

setDefaultTimeout(120_000);

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
let holder: Executor;
let db: Executor;
/** Sends no mail, so an account without a password has no way in. */
let server: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  holder = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
  db = pool;
  server = aLinkServer(db, { mail: false });
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const said = async (response: Response): Promise<string> =>
  response.status < 300
    ? String(response.status)
    : `${String(response.status)} ${(await errorOf(response)).code ?? ''}`;

/** A workspace with an owner who has a password, and another owner as `second` says. */
const twoOwners = async (second: {
  password: boolean;
}): Promise<{ readonly world: HandoverWorld; readonly other: LinkPerson }> => {
  const world = await aHandoverWorld(server, { ownerSuspended: false });
  const other = await aMember(server, world, 'cs-other', { role: 'owner', ...second });
  await aMember(server, world, 'cs-member');
  return { world, other };
};

const leaves = async ({ workspaceId, owner }: HandoverWorld): Promise<Response> =>
  await call(server, 'DELETE', `/api/workspaces/${workspaceId}/membership`, {
    cookie: owner.cookie,
  });

describe('integration: one answer to who can sign in', () => {
  test('the last owner something signs in to does not go while only others are left', async () => {
    const { world, other } = await twoOwners({ password: false });
    const asked = async (method: 'PATCH' | 'DELETE', userId: string): Promise<string> =>
      await said(
        await call(server, method, `/api/workspaces/${world.workspaceId}/members/${userId}`, {
          cookie: world.owner.cookie,
          ...(method === 'PATCH' ? { body: { role: 'admin' } } : {}),
        }),
      );
    expect(await asked('PATCH', world.owner.userId)).toBe('409 LAST_OWNER');
    expect(await said(await leaves(world))).toBe('409 LAST_OWNER');
    expect(
      await said(
        await call(server, 'POST', '/api/me/erase', {
          cookie: world.owner.cookie,
          body: { confirm: world.owner.username },
        }),
      ),
    ).toBe('409 LAST_OWNER');
    expect(await roleIn(db, world.workspaceId, world.owner.userId)).toBe('owner');
    // The one who counts for nothing goes as anybody does.
    expect(await asked('DELETE', other.userId)).toBe('204');
  });

  test('the users page counts the workspace as theirs alone', async () => {
    const { world } = await twoOwners({ password: false });
    const detail = await call(server, 'GET', `/api/server/users/${world.owner.userId}`, {
      cookie: world.admin.cookie,
    });
    expect(await detail.json()).toMatchObject({
      soleOwnerships: { count: 1, workspaceNames: ['Liman Basım'] },
    });
    const shared = await twoOwners({ password: true });
    const other = await call(server, 'GET', `/api/server/users/${shared.world.owner.userId}`, {
      cookie: shared.world.admin.cookie,
    });
    expect(await other.json()).toMatchObject({
      soleOwnerships: { count: 0, workspaceNames: [] },
    });
  });

  test('no workspace is made for an account nothing signs in to', async () => {
    const admin = await aLinkPerson(server, 'cs-maker', { administers: true });
    const wayless = await aLinkPerson(server, 'cs-wayless', { password: false });
    const slug = aUniqueSlug('cs');
    const response = await call(server, 'POST', '/api/server/workspaces', {
      cookie: admin.cookie,
      body: { name: 'For them', slug, ownerEmail: wayless.email },
    });
    expect([response.status, (await errorOf(response)).details?.reason]).toEqual([
      403,
      'no-way-in',
    ]);
    expect(
      await db.selectFrom('workspaces').select('id').where('slug', '=', slug).execute(),
    ).toEqual([]);
  });

  const closed: readonly [string, string, (tx: Transaction, userId: string) => Promise<void>][] = [
    [
      'suspended',
      'owner-unavailable',
      async (tx, userId): Promise<void> => {
        await suspended(tx, userId, systemClock.now());
      },
    ],
    [
      'left with nothing to sign in with',
      'no-way-in',
      async (tx, userId): Promise<void> => {
        await tx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
        await tx.deleteFrom('accounts').where('user_id', '=', userId).execute();
      },
    ],
  ];

  test.each(closed)(
    'a workspace made for an account being %s at that moment waits, and is not made',
    async (_, reason, close) => {
      const admin = await aLinkPerson(server, 'cs-maker', { administers: true });
      const owner = await aLinkPerson(server, 'cs-closing');
      const slug = aUniqueSlug('cs');
      const sent: Promise<Response>[] = [];
      await holder.transaction().execute(async (transaction) => {
        await close(transaction, owner.userId);
        sent.push(
          call(server, 'POST', '/api/server/workspaces', {
            cookie: admin.cookie,
            body: { name: 'For them', slug, ownerEmail: owner.email },
          }),
        );
        await waitingFor(db, 1);
      });
      const [response] = await Promise.all(sent);
      expect(response && (await errorOf(response)).details?.reason).toBe(reason);
      expect(
        await db.selectFrom('workspaces').select('id').where('slug', '=', slug).execute(),
      ).toEqual([]);
    },
  );

  test('the last owner leaves while the other loses their way in: the leaving sees it', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { world, other } = await twoOwners({ password: true });
      const sent: Promise<Response>[] = [];
      // As a removed way in is written: the person's row for update, then the account that signed in.
      await holder.transaction().execute(async (transaction) => {
        await sql`select id from users where id = ${other.userId} for update`.execute(transaction);
        sent.push(leaves(world));
        await waitingFor(db, 1);
        await transaction.deleteFrom('accounts').where('user_id', '=', other.userId).execute();
      });
      const [left] = await Promise.all(sent);
      if (left === undefined) throw new Error('the owner did not leave');
      expect(await said(left)).toBe('409 LAST_OWNER');
      expect(await roleIn(db, world.workspaceId, world.owner.userId)).toBe('owner');
    }
  });
});
