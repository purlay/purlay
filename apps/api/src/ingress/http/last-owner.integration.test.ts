/**
 * The last owner who can sign in stays (I-2, #2527), over HTTP: every act by which an owner goes, beside another owner in
 * every state an account can be in, and beside that owner being suspended or going at the same moment. Access withdrawn by
 * a directory and offboarding ask the same rule, in `modules/workspaces/provisioning`.
 *
 * On a cloned database with real connections; whoever comes second is held by a row lock of the test's own, never by the
 * clock.
 */
import { AsyncResource } from 'node:async_hooks';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import {
  WORKSPACE_DELETION_GRACE_DAYS,
  type ServerUserDetail,
  type ServerWorkspacePage,
} from '@purlay/types';
import type { WorkspaceMemberAccess } from '@purlay/types/workspace-provisioning';
import { DAY_MS, fixedClock, systemClock } from '../../platform/clock';
import { PUSH_PERSON_LOCK } from '../../platform/push-policy';
import { SESSION_COOKIE } from '../../platform/cookies';
import { chatWorkspacePurge } from '../../features/chat/messages/workspace-purge';
import { purgeWorkspaces } from '../../modules/workspaces/deletion-purge';
import { aRecordingLogger, testConfig, testDependencies } from '../../testing/doubles';
import { aRoom } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { aMemoryStore } from '../../testing/storage';
import { aKeptPassword, aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';

/** The job as a scheduler runs it: outside the request a test sent before it, whose session its trail would name. */
const cleanUp = AsyncResource.bind(purgeWorkspaces);

let cloned: ClonedDatabase;
let db: Executor;
let pool: ReturnType<typeof createDatabase>;
let app: HttpApplication;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 6 });
  app = createApp(
    testDependencies({
      database: pool,
      config: testConfig({ APP_URL: ORIGIN, WORKSPACE_PROVISIONING_READY: true }),
      clock: systemClock,
    }),
  );
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const cookieOf = async (userId: string): Promise<string> =>
  `${SESSION_COOKIE}=${(await aSession(db, systemClock, userId)).token}`;

const send = async (
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> =>
  await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

const outcomeOf = async (response: Response): Promise<string> => {
  if (response.ok) return 'done';
  const { error } = (await response.json()) as { error: { code: string } };
  return `${String(response.status)} ${error.code}`;
};

interface World {
  readonly workspaceId: string;
  readonly ada: TestUser;
  readonly bob: TestUser;
  /** Not an owner: somebody the workspace could be handed to. */
  readonly cy: TestUser;
}

/** A workspace with two owners, ada and bob, and a member, cy. */
const aWorkspace = async (): Promise<World> => {
  const room = await aRoom(db, ['ada', 'bob', 'cy']);
  const { ada, bob, cy } = room.members;
  if (ada === undefined || bob === undefined || cy === undefined) throw new Error('nobody there');
  await db
    .updateTable('workspace_members')
    .set({ role: 'owner' })
    .where('workspace_id', '=', room.workspaceId)
    .where('user_id', '=', bob.userId)
    .execute();
  // The server here sends no mail: an owner counts only with something to sign in with (D-567).
  for (const person of [ada, bob, cy]) await aKeptPassword(db, person.userId);
  const account = (person: { readonly userId: string }): Promise<TestUser> =>
    db
      .selectFrom('users')
      .select(['id as userId', 'username', 'email'])
      .where('id', '=', person.userId)
      .executeTakeFirstOrThrow();
  return {
    workspaceId: room.workspaceId,
    ada: await account(ada),
    bob: await account(bob),
    cy: await account(cy),
  };
};

/** Every act by which an owner goes, done by themselves: what they sign in with is made before the act is timed. */
type Going = (world: World, who: TestUser) => Promise<() => Promise<Response>>;
const GOING: Readonly<Record<string, Going>> = {
  leaving: async ({ workspaceId }, { userId }) => {
    const cookie = await cookieOf(userId);
    return () => send(cookie, 'DELETE', `/api/workspaces/${workspaceId}/membership`);
  },
  'stepping down': async ({ workspaceId }, { userId }) => {
    const cookie = await cookieOf(userId);
    return () =>
      send(cookie, 'PATCH', `/api/workspaces/${workspaceId}/members/${userId}`, { role: 'admin' });
  },
  'taking oneself out': async ({ workspaceId }, { userId }) => {
    const cookie = await cookieOf(userId);
    return () => send(cookie, 'DELETE', `/api/workspaces/${workspaceId}/members/${userId}`);
  },
  'erasing the account': async (_world, { userId, username }) => {
    const cookie = await cookieOf(userId);
    return () => send(cookie, 'POST', '/api/me/erase', { confirm: username });
  },
};
const goings = Object.entries(GOING).map(([act, going]) => ({ act, going }));

/** Every state the other owner's account can be in, and whether they can sign in then. */
const STATES = [
  { state: 'active', set: {}, counts: true },
  { state: 'suspended', set: { suspended_at: new Date() }, counts: false },
  { state: 'waiting for approval', set: { admission_state: 'pending' as const }, counts: false },
  { state: 'turned away', set: { admission_state: 'denied' as const }, counts: false },
  {
    state: 'yet to verify the address its admission asked for',
    set: { admission_requires_verified_email: true, email_verified: false },
    counts: false,
  },
  {
    state: 'verified where its admission asked for it',
    set: { admission_requires_verified_email: true, email_verified: true },
    counts: true,
  },
  {
    state: 'unverified where nothing asked for it',
    set: { admission_requires_verified_email: false, email_verified: false },
    counts: true,
  },
] as const;

const anAdministrator = async (): Promise<string> => {
  const { userId } = await aUserRow(db, 'root');
  await db
    .updateTable('users')
    .set({ is_server_admin: true, email_verified: true })
    .where('id', '=', userId)
    .execute();
  return await cookieOf(userId);
};

const suspend = async (cookie: string, { userId }: TestUser): Promise<Response> =>
  await send(cookie, 'PUT', `/api/server/accounts/${userId}/suspension`, {});

describe('integration: an owner goes beside another owner', () => {
  describe.each(goings)('$act', ({ going }) => {
    test.each(STATES)('who is $state', async ({ set, counts }) => {
      const world = await aWorkspace();
      if (Object.keys(set).length > 0)
        await db.updateTable('users').set(set).where('id', '=', world.bob.userId).execute();
      const go = await going(world, world.ada);
      expect(await outcomeOf(await go())).toBe(counts ? 'done' : '409 LAST_OWNER');
      if (counts) return;
      // What the refusal asks for: somebody else made an owner. Then the same act is done.
      const cookie = await cookieOf(world.ada.userId);
      const members = `/api/workspaces/${world.workspaceId}/members`;
      expect(
        (await send(cookie, 'PATCH', `${members}/${world.cy.userId}`, { role: 'owner' })).status,
      ).toBe(200);
      expect(await outcomeOf(await (await going(world, world.ada))())).toBe('done');
    });
  });

  test('a suspended owner may be taken out or given another role by the one who is left', async () => {
    for (const change of ['PATCH', 'DELETE']) {
      const { workspaceId, ada, bob } = await aWorkspace();
      expect((await suspend(await anAdministrator(), bob)).status).toBe(204);
      const answer = await send(
        await cookieOf(ada.userId),
        change,
        `/api/workspaces/${workspaceId}/members/${bob.userId}`,
        change === 'PATCH' ? { role: 'member' } : undefined,
      );
      expect(answer.ok).toBe(true);
    }
  });
});

/** Waits until everything sent waits for a lock or has its answer; given up on before the test is, so its locks go. */
const heldUp = async (unanswered: () => number): Promise<void> => {
  const deadline = performance.now() + 3_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(db);
    if ((rows[0]?.waiting ?? 0) >= unanswered()) return;
    if (performance.now() > deadline) throw new Error('neither an answer nor a lock it waits for');
  }
};

/** The acts one after the other, the first held up until the second waits too. */
const inOrder = async (
  hold: (holding: Executor) => Promise<unknown>,
  acts: readonly (() => Promise<Response>)[],
): Promise<readonly string[]> => {
  const sent: Promise<string>[] = [];
  let unanswered = 0;
  await db.transaction().execute(async (holding) => {
    await hold(holding);
    for (const act of acts) {
      unanswered += 1;
      sent.push(
        act()
          .then(outcomeOf)
          .finally(() => {
            unanswered -= 1;
          }),
      );
      await heldUp(() => unanswered);
    }
  });
  return await Promise.all(sent);
};

describe('integration: an owner goes at the moment the other one does', () => {
  describe.each(goings)('$act', ({ going }) => {
    test('the other is suspended first: it waits for that, and is refused', async () => {
      const world = await aWorkspace();
      const administrator = await anAdministrator();
      const go = await going(world, world.ada);
      expect(
        await inOrder(
          (holding): Promise<unknown> =>
            holding
              .selectFrom('users')
              .select('id')
              .where('id', '=', world.bob.userId)
              .forUpdate()
              .execute(),
          [(): Promise<Response> => suspend(administrator, world.bob), go],
        ),
      ).toEqual(['done', '409 LAST_OWNER']);
    });

    test('the other is suspended after: both are done, and the console says nobody can sign in', async () => {
      const world = await aWorkspace();
      const administrator = await anAdministrator();
      const go = await going(world, world.ada);
      expect(
        await inOrder(
          (holding): Promise<unknown> =>
            holding
              .selectFrom('users')
              .select('id')
              .where('id', '=', world.bob.userId)
              .forUpdate()
              .execute(),
          [go, (): Promise<Response> => suspend(administrator, world.bob)],
        ),
      ).toEqual(['done', 'done']);
      expect((await listed(administrator, world.workspaceId))?.hasUsableOwner).toBe(false);
    });

    test('both owners at once: one goes, the other stays', async () => {
      const world = await aWorkspace();
      const acts = [await going(world, world.ada), await going(world, world.bob)];
      expect(
        await inOrder(
          (holding): Promise<unknown> =>
            holding
              .selectFrom('workspaces')
              .select('id')
              .where('id', '=', world.workspaceId)
              .forUpdate()
              .execute(),
          acts,
        ),
      ).toEqual(['done', '409 LAST_OWNER']);
    });
  });
});

/** Holds the workspace's row, which every act below waits on, so the first sent is the first done. */
const theWorkspace =
  ({ workspaceId }: World) =>
  (holding: Executor): Promise<unknown> =>
    holding
      .selectFrom('workspaces')
      .select('id')
      .where('id', '=', workspaceId)
      .forUpdate()
      .execute();

describe('integration: the owner of a workspace whose deletion was asked for', () => {
  /** Ada its one owner, bob and cy still in it, and its deletion asked for by ada. */
  const aDoomedWorkspace = async (): Promise<{
    world: World;
    takeBack: () => Promise<Response>;
  }> => {
    const world = await aWorkspace();
    const { workspaceId, ada, bob } = world;
    const cookie = await cookieOf(ada.userId);
    const members = `/api/workspaces/${workspaceId}/members`;
    expect((await send(cookie, 'PATCH', `${members}/${bob.userId}`, { role: 'member' })).ok).toBe(
      true,
    );
    const { name } = await db
      .selectFrom('workspaces')
      .select('name')
      .where('id', '=', workspaceId)
      .executeTakeFirstOrThrow();
    const deletion = `/api/workspaces/${workspaceId}/deletion`;
    expect((await send(cookie, 'POST', deletion, { confirm: name })).ok).toBe(true);
    const again = await cookieOf(ada.userId);
    return { world, takeBack: () => send(again, 'DELETE', deletion) };
  };
  const marks = async ({ workspaceId }: World): Promise<unknown> => {
    const row = await db
      .selectFrom('workspaces')
      .select(['deleted_at', 'purged_at'])
      .where('id', '=', workspaceId)
      .executeTakeFirstOrThrow();
    return { deleted: row.deleted_at !== null, purged: row.purged_at !== null };
  };
  const erasing = GOING['erasing the account'];
  if (erasing === undefined) throw new Error('no such act');

  test('erases their account, and the clean-up still empties the workspace when it is due', async () => {
    const { world } = await aDoomedWorkspace();
    expect(await outcomeOf(await (await erasing(world, world.ada))())).toBe('done');
    expect(await marks(world)).toEqual({ deleted: true, purged: false });
    const due = Date.now() + (WORKSPACE_DELETION_GRACE_DAYS + 1) * DAY_MS;
    await cleanUp(
      {
        database: pool,
        clock: fixedClock(new Date(due)),
        log: aRecordingLogger().log,
        storage: aMemoryStore(),
      },
      chatWorkspacePurge,
    );
    expect(await marks(world)).toEqual({ deleted: true, purged: true });
  });

  test('erased first: the deletion is not taken back, to a workspace nobody owns', async () => {
    const { world, takeBack } = await aDoomedWorkspace();
    const erase = await erasing(world, world.ada);
    expect(await inOrder(theWorkspace(world), [erase, takeBack])).toEqual([
      'done',
      '401 UNAUTHENTICATED',
    ]);
    expect(await marks(world)).toEqual({ deleted: true, purged: false });
  });

  test('taken back first: the erasure finds a workspace with people in it, and is refused', async () => {
    const { world, takeBack } = await aDoomedWorkspace();
    const erase = await erasing(world, world.ada);
    expect(await inOrder(theWorkspace(world), [takeBack, erase])).toEqual([
      'done',
      '409 LAST_OWNER',
    ]);
    expect(await marks(world)).toEqual({ deleted: false, purged: false });
  });
});

describe('integration: an owner is made, the one before goes, and the new one goes, all at once', () => {
  test.each(goings)('$act: the new owner is one by then, and is refused', async ({ going }) => {
    const world = await aWorkspace();
    const { workspaceId, ada, bob } = world;
    await db
      .updateTable('workspace_members')
      .set({ role: 'member' })
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', bob.userId)
      .execute();
    const cookie = await cookieOf(ada.userId);
    const path = `/api/workspaces/${workspaceId}`;
    expect(
      await inOrder(theWorkspace(world), [
        (): Promise<Response> =>
          send(cookie, 'PATCH', `${path}/members/${bob.userId}`, { role: 'owner' }),
        (): Promise<Response> => send(cookie, 'DELETE', `${path}/membership`),
        await going(world, bob),
      ]),
    ).toEqual(['done', 'done', '409 LAST_OWNER']);
  });
});

describe('integration: an account is made an owner of another workspace while its erasure waits', () => {
  test('the other owner there leaves: the erasure is done, and the leaving is refused', async () => {
    const [held, joined] = [await aWorkspace(), await aWorkspace()];
    const { bob } = held;
    const erase = await GOING['erasing the account']?.(held, bob);
    const leave = await GOING['leaving']?.(joined, joined.ada);
    if (erase === undefined || leave === undefined) throw new Error('no such act');
    await db
      .updateTable('workspace_members')
      .set({ role: 'member' })
      .where('workspace_id', '=', joined.workspaceId)
      .where('user_id', '=', joined.bob.userId)
      .execute();
    const sent: Promise<string>[] = [];
    // Held to the end: the erasure takes it once it holds the workspaces and the person.
    await db.transaction().execute(async (lastStep) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${bob.userId}, ${PUSH_PERSON_LOCK}))`.execute(
        lastStep,
      );
      await db.transaction().execute(async (holding) => {
        await theWorkspace(held)(holding);
        sent.push(erase().then(outcomeOf));
        await heldUp(() => 1);
        await db
          .insertInto('workspace_members')
          .values({ workspace_id: joined.workspaceId, user_id: bob.userId, role: 'owner' })
          .execute();
      });
      await heldUp(() => 1);
      sent.push(leave().then(outcomeOf));
      await heldUp(() => 2);
    });
    expect(await Promise.all(sent)).toEqual(['done', '409 LAST_OWNER']);
  });

  test('put into one more every time the locks are taken: it is refused, nothing is changed, and it is done when asked again', async () => {
    const world = await aWorkspace();
    const { bob } = world;
    let joined = 0;
    const locking = new WeakSet<object>();
    const database = pool.withPlugin({
      transformQuery: ({ node, queryId }) => {
        // Their first workspace's row: locked once each time the locks are taken, however many there are by then.
        if (
          node.kind === 'SelectQueryNode' &&
          node.endModifiers?.some(({ modifier }) => modifier === 'ForUpdate') &&
          JSON.stringify(node.where).includes(world.workspaceId)
        )
          locking.add(queryId);
        return node;
      },
      transformResult: async ({ queryId, result }) => {
        if (locking.has(queryId)) {
          joined += 1;
          const { id } = await db
            .insertInto('workspaces')
            .values({
              name: 'Joined',
              slug: `joined-${crypto.randomUUID()}`,
              created_by: world.ada.userId,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          await db
            .insertInto('workspace_members')
            .values({ workspace_id: id, user_id: bob.userId, role: 'member' })
            .execute();
        }
        return result;
      },
    });
    const busy = createApp(
      testDependencies({ database, config: testConfig({ APP_URL: ORIGIN }), clock: systemClock }),
    );
    const cookie = await cookieOf(bob.userId);
    const refused = await busy.handle(
      new Request(`${ORIGIN}/api/me/erase`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: bob.username }),
      }),
    );
    expect(await outcomeOf(refused)).toBe('503 DATABASE_UNAVAILABLE');
    expect(joined).toBe(5);
    const account = await db
      .selectFrom('users')
      .select(['username', 'email', 'deleted_at'])
      .where('id', '=', bob.userId)
      .executeTakeFirstOrThrow();
    expect(account).toEqual({ username: bob.username, email: bob.email, deleted_at: null });
    // The session it was asked with stands, and nobody else puts them anywhere now.
    expect(
      await outcomeOf(await send(cookie, 'POST', '/api/me/erase', { confirm: bob.username })),
    ).toBe('done');
  });
});

describe('integration: the access of an owner is ended', () => {
  test('not of the last one something signs in to on this server, and the preview says so', async () => {
    const { workspaceId, ada, bob } = await aWorkspace();
    // A letter would sign bob in, and this server sends none: he has no way in.
    await db
      .updateTable('users')
      .set({ email_verified: true })
      .where('id', '=', bob.userId)
      .execute();
    await db.deleteFrom('accounts').where('user_id', '=', bob.userId).execute();
    const cookie = await cookieOf(ada.userId);
    const access = `/api/workspaces/${workspaceId}/access/people/${ada.userId}`;
    const ended = async (path: string): Promise<Response> => {
      const { revision } = (await (
        await send(cookie, 'GET', access)
      ).json()) as WorkspaceMemberAccess;
      const body = path === 'offboarding' ? { revision, confirm: true } : { revision };
      return await send(cookie, 'POST', `${access}/${path}`, body);
    };
    expect(await (await ended('offboarding/preview')).json()).toMatchObject({
      canOffboard: false,
      reason: 'last_owner',
    });
    expect(await outcomeOf(await ended('offboarding'))).toBe('409 LAST_OWNER');
    await aKeptPassword(db, bob.userId);
    expect(await outcomeOf(await ended('offboarding'))).toBe('done');
  });
});

describe('integration: somebody whose access was ended is let back in while their account is erased', () => {
  test.each([true, false])('let in first: %p', async (letInFirst) => {
    const world = await aWorkspace();
    const { workspaceId, ada, bob } = world;
    const cookie = await cookieOf(ada.userId);
    const access = `/api/workspaces/${workspaceId}/access/people/${bob.userId}`;
    const revisionOf = async (answer: Response): Promise<string> => {
      expect(answer.status).toBe(200);
      return ((await answer.json()) as WorkspaceMemberAccess).revision;
    };
    const ended = await send(cookie, 'POST', `${access}/offboarding`, {
      revision: await revisionOf(await send(cookie, 'GET', access)),
      confirm: true,
    });
    const revision = await revisionOf(ended);
    const letIn = (): Promise<Response> =>
      send(cookie, 'POST', `${access}/readmission`, { revision, confirm: true });
    const erase = await GOING['erasing the account']?.(world, bob);
    if (erase === undefined) throw new Error('no such act');
    const answers = await inOrder(
      async (holding) =>
        await holding
          .selectFrom('users')
          .select('id')
          .where('id', '=', bob.userId)
          .forUpdate()
          .execute(),
      letInFirst ? [letIn, erase] : [erase, letIn],
    );
    expect(answers).toEqual(letInFirst ? ['done', 'done'] : ['done', '404 USER_NOT_FOUND']);
    // Somebody who comes second finds nobody to let in.
    const memberships = await db
      .selectFrom('workspace_members')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', bob.userId)
      .execute();
    expect(memberships).toHaveLength(letInFirst ? 1 : 0);
  });
});

describe('integration: somebody leaves while they are being removed', () => {
  test('they are out already, and are told so', async () => {
    const world = await aWorkspace();
    const [owner, own] = [await cookieOf(world.ada.userId), await cookieOf(world.cy.userId)];
    const path = `/api/workspaces/${world.workspaceId}`;
    expect(
      await inOrder(theWorkspace(world), [
        (): Promise<Response> => send(owner, 'DELETE', `${path}/members/${world.cy.userId}`),
        (): Promise<Response> => send(own, 'DELETE', `${path}/membership`),
      ]),
    ).toEqual(['done', '404 WORKSPACE_NOT_FOUND']);
  });
});

const listed = async (
  cookie: string,
  workspaceId: string,
): Promise<ServerWorkspacePage['data'][number] | undefined> => {
  await db
    .updateTable('workspaces')
    .set({ name: workspaceId })
    .where('id', '=', workspaceId)
    .execute();
  const answer = await send(cookie, 'GET', `/api/server/workspaces?q=${workspaceId}`);
  return ((await answer.json()) as ServerWorkspacePage).data[0];
};

const soleOwnerships = async (
  cookie: string,
  { userId }: TestUser,
): Promise<ServerUserDetail['soleOwnerships']> =>
  ((await (await send(cookie, 'GET', `/api/server/users/${userId}`)).json()) as ServerUserDetail)
    .soleOwnerships;

describe('integration: what the console says of owners', () => {
  test('a suspended owner is marked, and a workspace nobody who can sign in owns; lifting it takes both back', async () => {
    const { workspaceId, ada, bob } = await aWorkspace();
    const administrator = await anAdministrator();
    const said = async (): Promise<unknown> => {
      const workspace = await listed(administrator, workspaceId);
      const suspended = new Map(workspace?.owners.map((owner) => [owner.id, owner.suspended]));
      return [suspended.get(ada.userId), suspended.get(bob.userId), workspace?.hasUsableOwner];
    };
    expect(await said()).toEqual([false, false, true]);
    await suspend(administrator, bob);
    expect(await said()).toEqual([false, true, true]);
    await suspend(administrator, ada);
    expect(await said()).toEqual([true, true, false]);
    await send(administrator, 'DELETE', `/api/server/accounts/${ada.userId}/suspension`, {});
    expect(await said()).toEqual([false, true, true]);
  });

  test('names what suspending an account leaves without an owner: five by name, and how many', async () => {
    const administrator = await anAdministrator();
    const { workspaceId, ada, bob } = await aWorkspace();
    expect(await soleOwnerships(administrator, ada)).toEqual({ count: 0, workspaceNames: [] });
    await suspend(administrator, bob);
    expect(await soleOwnerships(administrator, ada)).toEqual({
      count: 1,
      workspaceNames: ['Room'],
    });
    // One on its way out needs no owner.
    await db
      .updateTable('workspaces')
      .set({ deleted_at: new Date() })
      .where('id', '=', workspaceId)
      .execute();
    const others = Array.from({ length: 6 }, (_, index) => ({
      id: crypto.randomUUID(),
      name: `Çalışma ${String(6 - index)}`,
      slug: `sole-${crypto.randomUUID()}`,
      created_by: ada.userId,
    }));
    await db.insertInto('workspaces').values(others).execute();
    await db
      .insertInto('workspace_members')
      .values(
        others.map(({ id }) => ({ workspace_id: id, user_id: ada.userId, role: 'owner' as const })),
      )
      .execute();
    expect(await soleOwnerships(administrator, ada)).toEqual({
      count: 6,
      workspaceNames: [1, 2, 3, 4, 5].map((index) => `Çalışma ${String(index)}`),
    });
  });
});
