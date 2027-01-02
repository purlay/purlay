/**
 * What happens beside the administrator's deletion of a workspace (D-570), with connections held at chosen points: an owner
 * who asks at the same moment, a second administrator, a hand-over, the owner's erasure and the purge at work. Each act that
 * waits asks again under the lock, and one line stands on each trail for what was done.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { holdWorkspace } from '../../modules/auth/person-locks';
import { somebodyWaits } from '../../testing/at-work';
import {
  consoleDeletes,
  consoleTakesBack,
  deletionOf,
  deletionTrails,
  named,
  ownerDeletes,
} from '../../testing/console-deletion';
import { handOver, roleIn, suspended } from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  inTurn,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSuspensionWorld, type SuspensionWorld } from '../../testing/suspension-world';

setDefaultTimeout(20_000);

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
let holder: ClonedDatabase['db'];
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

const aWorld = async (): Promise<SuspensionWorld> => {
  const world = await aSuspensionWorld(server);
  await named(db, world);
  return world;
};

const anotherAdministrator = async (): Promise<LinkPerson> =>
  await aLinkPerson(server, 'wr-admin', { administers: true });

/**
 * Sends both while somebody is at work in the workspace, the first ahead of the second at its gate, then lets go: which of
 * them is done first is chosen here, not by chance.
 */
const atTheGate = async (
  workspaceId: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<readonly [Response, Response]> => {
  const sent: Promise<Response>[] = [];
  await holder.transaction().execute(async (transaction) => {
    await holdWorkspace(transaction, workspaceId);
    sent.push(first());
    await waitingFor(holder, 1);
    sent.push(second());
    await waitingFor(holder, 2);
  });
  const [one, two] = await Promise.all(sent);
  if (one === undefined || two === undefined) throw new Error('an act was not sent');
  return [one, two];
};

const lines = async (workspaceId: string): Promise<readonly number[]> => {
  const { workspace, server: ofServer } = await deletionTrails(db, workspaceId);
  return [workspace.length, ofServer.length];
};

const codeOf = async (response: Response): Promise<readonly [number, string | undefined]> => [
  response.status,
  (await errorOf(response)).code,
];

describe('integration: an owner and the administrator ask for a deletion at the same moment', () => {
  test('the owner first: it is the owner’s, asked once, and nobody is written to', async () => {
    const world = await aWorld();
    const letters = server.letters.length;
    const answers = await atTheGate(
      world.workspaceId,
      async () => await ownerDeletes(server, world.owner, world),
      async () => await consoleDeletes(server, world.admin, world),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await answers[1].json()).toEqual(await answers[0].json());
    expect((await deletionOf(db, world.workspaceId)).console_deletion_at).toBeNull();
    expect(await lines(world.workspaceId)).toEqual([1, 0]);
    expect(server.letters).toHaveLength(letters);
  });

  test('the administrator first: it is theirs, asked once, and its owner is written to once', async () => {
    const world = await aWorld();
    const letters = server.letters.length;
    const answers = await atTheGate(
      world.workspaceId,
      async () => await consoleDeletes(server, world.admin, world),
      async () => await ownerDeletes(server, world.owner, world),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    const row = await deletionOf(db, world.workspaceId);
    expect(row.console_deletion_by).toBe(world.admin.userId);
    expect(row.console_deletion_at).toEqual(row.deleted_at);
    expect(await lines(world.workspaceId)).toEqual([1, 1]);
    expect(server.letters).toHaveLength(letters + 1);
  });
});

describe('integration: an administrator who stops being one while their act waits at the gate', () => {
  /** Sends the act while somebody is at work there, and takes the standing away before it is let through. */
  const demotedAtTheGate = async (
    world: SuspensionWorld,
    act: () => Promise<Response>,
  ): Promise<Response> => {
    const sent: Promise<Response>[] = [];
    await holder.transaction().execute(async (transaction) => {
      await holdWorkspace(transaction, world.workspaceId);
      sent.push(act());
      await waitingFor(holder, 1);
      await transaction
        .updateTable('users')
        .set({ is_server_admin: false })
        .where('id', '=', world.admin.userId)
        .execute();
    });
    const [answer] = await Promise.all(sent);
    if (answer === undefined) throw new Error('the act was not sent');
    return answer;
  };

  test('asking is the stranger’s 404, and nothing is done or sent', async () => {
    const world = await aWorld();
    const letters = server.letters.length;
    const answer = await demotedAtTheGate(
      world,
      async () => await consoleDeletes(server, world.admin, world),
    );
    expect(answer.status).toBe(404);
    expect((await deletionOf(db, world.workspaceId)).deleted_at).toBeNull();
    expect(await lines(world.workspaceId)).toEqual([0, 0]);
    expect(server.letters).toHaveLength(letters);
  });

  test('taking back is the stranger’s 404, and the deletion stands', async () => {
    const world = await aWorld();
    expect((await consoleDeletes(server, world.admin, world)).status).toBe(200);
    const asked = await deletionOf(db, world.workspaceId);
    const answer = await demotedAtTheGate(
      world,
      async () => await consoleTakesBack(server, world.admin, world),
    );
    expect(answer.status).toBe(404);
    expect(await deletionOf(db, world.workspaceId)).toEqual(asked);
    expect(await lines(world.workspaceId)).toEqual([1, 1]);
  });
});

describe('integration: two administrators', () => {
  test('both ask: the first one’s name stays, on one line, with one letter', async () => {
    const world = await aWorld();
    const other = await anotherAdministrator();
    const letters = server.letters.length;
    const answers = await inTurn(
      holder,
      async () => await consoleDeletes(server, world.admin, world),
      async () => await consoleDeletes(server, other, world),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect((await deletionOf(db, world.workspaceId)).console_deletion_by).toBe(world.admin.userId);
    expect(await lines(world.workspaceId)).toEqual([1, 1]);
    expect(server.letters).toHaveLength(letters + 1);
  });

  test('both take it back: done once', async () => {
    const world = await aWorld();
    const other = await anotherAdministrator();
    await consoleDeletes(server, world.admin, world);
    const answers = await inTurn(
      holder,
      async () => await consoleTakesBack(server, world.admin, world),
      async () => await consoleTakesBack(server, other, world),
    );
    expect(answers.map(({ status }) => status)).toEqual([204, 204]);
    expect(await lines(world.workspaceId)).toEqual([2, 2]);
  });
});

describe('integration: a hand-over beside the administrator’s deletion', () => {
  test('after it finds no workspace; before it, the new owner is written to as one of its owners', async () => {
    for (const deletesFirst of [true, false]) {
      const world = await aWorld();
      await suspended(db, world.owner.userId, server.clock.now());
      const other = await anotherAdministrator();
      const acts = [
        async (): Promise<Response> => await consoleDeletes(server, world.admin, world),
        async (): Promise<Response> =>
          await handOver(server, { ...world, admin: other }, world.member.userId),
      ] as const;
      const before = server.letters.length;
      const [first, last] = deletesFirst ? acts : ([acts[1], acts[0]] as const);
      const answers = await inTurn(holder, first, last);
      expect(answers.map(({ status }) => status)).toEqual(deletesFirst ? [200, 404] : [200, 200]);
      expect(await roleIn(db, world.workspaceId, world.member.userId)).toBe(
        deletesFirst ? 'member' : 'owner',
      );
      const { email } = await db
        .selectFrom('users')
        .select('email')
        .where('id', '=', world.member.userId)
        .executeTakeFirstOrThrow();
      const deletionLetters = server.letters
        .slice(before)
        .filter((letter) => letter.subject.includes('to be deleted') && letter.to === email);
      expect(deletionLetters).toHaveLength(deletesFirst ? 0 : 1);
    }
  });
});

describe('integration: the last owner’s erasure beside the administrator’s deletion', () => {
  test('before it is refused, since others are inside; after it goes through', async () => {
    for (const erasesFirst of [true, false]) {
      const world = await aWorld();
      const erase = async (): Promise<Response> =>
        await call(server, 'POST', '/api/me/erase', {
          body: { confirm: world.owner.username },
          cookie: world.owner.cookie,
        });
      const remove = async (): Promise<Response> =>
        await consoleDeletes(server, world.admin, world);
      const [first, last] = erasesFirst ? [erase, remove] : [remove, erase];
      const answers = await atTheGate(world.workspaceId, first, last);
      expect(answers.map(({ status }) => status)).toEqual(erasesFirst ? [409, 200] : [200, 204]);
      expect((await deletionOf(db, world.workspaceId)).console_deletion_at).not.toBeNull();
    }
  });
});

describe('integration: the purge at work beside taking it back', () => {
  /** Sends the act while `held` is done and not yet committed, lets go once it waits, and answers it. */
  const beside = async (
    held: (transaction: Transaction) => Promise<void>,
    act: () => Promise<Response>,
  ): Promise<Response> => {
    const sent: Promise<Response>[] = [];
    await holder.transaction().execute(async (transaction) => {
      await held(transaction);
      const response = act();
      sent.push(response);
      // Nobody hears of it here if it fails: it is awaited below.
      await Promise.race([somebodyWaits(db), response.catch(() => undefined)]);
    });
    const [response] = await Promise.all(sent);
    if (response === undefined) throw new Error('the act was not sent');
    return response;
  };

  test('a claim it waited for ends it: the erasure has begun, and nothing is taken back', async () => {
    const world = await aWorld();
    await consoleDeletes(server, world.admin, world);
    const row = await deletionOf(db, world.workspaceId);
    const response = await beside(
      async (transaction) => {
        await transaction
          .updateTable('workspaces')
          .set({ purge_started_at: server.clock.now() })
          .where('id', '=', world.workspaceId)
          .execute();
      },
      async () => await consoleTakesBack(server, world.admin, world),
    );
    expect(await codeOf(response)).toEqual([409, 'WORKSPACE_DELETION_STARTED']);
    expect(await deletionOf(db, world.workspaceId)).toEqual(row);
    expect(await lines(world.workspaceId)).toEqual([1, 1]);
  });
});
