/**
 * What is written of a message that is there already (an edit, a reaction, a pin, a deletion) goes through the workspace's
 * gate before it holds anything, as a new message does (#3198, D-139). Each of them holds the message, a membership or its
 * writer's account and then wants the workspace; who ends the workspace or a place in it holds that and then wants one of
 * those. Two of them that wait for each other, or three in a circle, were ended by the database with a 500.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { holdWorkspace, holdWorkspacesAlone } from '../../modules/auth/person-locks';
import { SESSION_COOKIE } from '../../platform/cookies';
import { DAY_MS, fixedClock } from '../../platform/clock';
import { somebodyWaits } from '../../testing/at-work';
import { aRecordingLogger } from '../../testing/doubles';
import { handOver, suspended } from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  waitingFor,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aRoom, type Room } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { aMemoryStore } from '../../testing/storage';
import { eraseContent } from '../../features/chat/messages/content-erasure';
import { purgeWorkspace } from '../../features/chat/messages/retention-purge';
import { deliverReminders } from '../../features/chat/reminders/delivery';
import { PUSH_QUIET_BUS } from '../../testing/pending-push';

/** Longer than any wait of an act that keeps the order: one that does not fails its own test, and not the end of the file. */
const HELD_UP_MS = 5_000;

let cloned: ClonedDatabase;
/** What holds and looks on, beside the server's own connections. */
let holder: ReturnType<typeof createDatabase>;
let pool: ReturnType<typeof createDatabase>;
let server: LinkTestServer;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  const url = new URL(cloned.connectionString);
  url.searchParams.set('options', `-c lock_timeout=${String(HELD_UP_MS)}`);
  pool = createDatabase({ connectionString: url.href, poolSize: 12 });
  holder = createDatabase({ connectionString: url.href, poolSize: 4 });
  server = aLinkServer(pool);
}, CLONE_HOOK_MS);
afterAll(async () => {
  await pool.destroy();
  await holder.destroy();
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface World {
  readonly room: Room;
  readonly cookies: Readonly<Record<string, string>>;
  /** Bob's, with Ada's reply under it. */
  readonly message: string;
}

const PEOPLE = ['ada', 'bob', 'carol'];

const userOf = ({ room }: World, name: string): string => room.members[name]?.userId ?? '';

const asked = async (
  { cookies }: Pick<World, 'cookies'>,
  who: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> =>
  await call(server, method, path, {
    cookie: cookies[who] ?? '',
    ...(body === undefined ? {} : { body }),
  });

const prepared = async (answer: Promise<Response>): Promise<void> => {
  expect((await answer).ok).toBe(true);
};

const aWorld = async (): Promise<World> => {
  const room = await aRoom(holder, PEOPLE);
  const cookies: Record<string, string> = {};
  for (const name of PEOPLE) {
    const { token } = await aSession(holder, server.clock, room.members[name]?.userId ?? '');
    cookies[name] = `${SESSION_COOKIE}=${token}`;
  }
  const message = messageId(server.clock.now());
  const path = `/api/channels/${room.channelId}/messages`;
  await prepared(asked({ cookies }, 'bob', 'POST', path, { id: message, content: 'When?' }));
  const reply = { id: messageId(server.clock.now()), content: 'On Monday', parentId: message };
  await prepared(asked({ cookies }, 'ada', 'POST', path, reply));
  return { room, cookies, message };
};

interface Writer {
  readonly who: string;
  readonly method: string;
  readonly path: (message: string) => string;
  readonly body?: () => unknown;
  /** What is there before. */
  readonly after?: Omit<Writer, 'after'>;
}

const THUMB = encodeURIComponent('👍');
const QUESTION = {
  version: 0,
  isQuestion: true,
  assigneeId: null,
  acceptedAnswerId: null,
  decisionNote: '',
  decisionUrl: null,
};
const of =
  (rest: string) =>
  (message: string): string =>
    `/api/messages/${message}${rest}`;

const REACTS: Writer = { who: 'ada', method: 'PUT', path: of(`/reactions/${THUMB}`) };
const PINS: Writer = { who: 'ada', method: 'PUT', path: of('/pin') };
const RESOLVES: Writer = { who: 'ada', method: 'POST', path: of('/resolve') };
const EDITS: Writer = {
  who: 'bob',
  method: 'PATCH',
  path: of(''),
  body: () => ({ content: 'When, please?' }),
};

const WRITERS: Readonly<Record<string, Writer>> = {
  'an edit': EDITS,
  'a reaction': REACTS,
  'a reaction taken back': { ...REACTS, method: 'DELETE', after: REACTS },
  'a pin': PINS,
  'a pin let go': { ...PINS, method: 'DELETE', after: PINS },
  'a thread resolved': RESOLVES,
  'a thread opened again': { ...RESOLVES, method: 'DELETE', after: RESOLVES },
  'a question made of it': {
    who: 'ada',
    method: 'PUT',
    path: of('/knowledge'),
    body: () => QUESTION,
  },
  'a deletion by its author': { who: 'bob', method: 'DELETE', path: of('') },
  'a deletion by an owner': { who: 'ada', method: 'DELETE', path: of('') },
  'a thread followed': {
    who: 'carol',
    method: 'PUT',
    path: of('/follow'),
    body: () => ({ following: true }),
  },
  'it hidden for oneself': { who: 'ada', method: 'PUT', path: of('/hidden') },
  'it saved': { who: 'ada', method: 'PUT', path: of('/saved'), body: () => ({}) },
  'a reminder of it': {
    who: 'ada',
    method: 'PUT',
    path: of('/reminder'),
    body: () => ({ remindAt: new Date(server.clock.now().getTime() + DAY_MS).toISOString() }),
  },
  'a report of it': {
    who: 'ada',
    method: 'POST',
    path: of('/report'),
    body: () => ({ reason: 'spam' }),
  },
};
const writers = Object.entries(WRITERS).map(([name, writer]) => ({ name, writer }));

const write = async (world: World, writer: Writer): Promise<Response> =>
  await asked(world, writer.who, writer.method, writer.path(world.message), writer.body?.());

const aWorldFor = async ({ after }: Writer): Promise<World> => {
  const world = await aWorld();
  if (after !== undefined) await prepared(write(world, after));
  return world;
};

/** What an ending may come to want while the writer waits: none of it may be held by then. */
const nobodyHoldsARow = async (ending: Executor, world: World): Promise<void> => {
  const { channelId, workspaceId } = world.room;
  await sql`select id from messages where channel_id = ${channelId} for update nowait`.execute(
    ending,
  );
  await sql`select id from channels where id = ${channelId} for update nowait`.execute(ending);
  await sql`select user_id from channel_members where channel_id = ${channelId} for update nowait`.execute(
    ending,
  );
  await sql`select user_id from workspace_members where workspace_id = ${workspaceId} for update nowait`.execute(
    ending,
  );
  await sql`select id from users where id in (${userOf(world, 'ada')}, ${userOf(world, 'bob')}, ${userOf(world, 'carol')}) for update nowait`.execute(
    ending,
  );
};

/** Begun while the workspace is held alone, and let on once `meanwhile` is done. */
const behindAnEnding = async (
  world: World,
  work: () => Promise<unknown>,
  meanwhile: (ending: Executor) => Promise<unknown>,
): Promise<void> => {
  let working: Promise<unknown> | undefined;
  try {
    await holder.transaction().execute(async (ending) => {
      await holdWorkspacesAlone(ending, [world.room.workspaceId]);
      let done = false;
      working = work().finally(() => {
        done = true;
      });
      // One that does not wait at all has ended by then, and is told from one that waits by it.
      await Promise.race([somebodyWaits(cloned.db), working]);
      expect(done).toBe(false);
      await nobodyHoldsARow(ending, world);
      await meanwhile(ending);
    });
  } finally {
    await working;
  }
};

describe('integration: what is written of a message, and the workspace’s gate', () => {
  describe.each(writers)('$name', ({ writer }) => {
    test('is done at once beside others at work there', async () => {
      const world = await aWorldFor(writer);
      const answer = await holder.transaction().execute(async (working) => {
        await holdWorkspace(working, world.room.workspaceId);
        return await write(world, writer);
      });
      expect(answer.ok).toBe(true);
    });

    test('waits for an ending with no row in hand, and is done after it', async () => {
      const world = await aWorldFor(writer);
      let answer: Response | undefined;
      await behindAnEnding(
        world,
        async () => {
          answer = await write(world, writer);
        },
        () => Promise.resolve(),
      );
      expect(answer?.ok).toBe(true);
    });

    test('finds nothing in a workspace that ended while it waited', async () => {
      const world = await aWorldFor(writer);
      let answer: Response | undefined;
      await behindAnEnding(
        world,
        async () => {
          answer = await write(world, writer);
        },
        async (ending) =>
          await ending
            .updateTable('workspaces')
            .set({ deleted_at: server.clock.now() })
            .where('id', '=', world.room.workspaceId)
            .execute(),
      );
      expect(answer?.status).toBe(404);
    });
  });

  test('whoever cannot see the message is told so at once, and not by how long the gate takes', async () => {
    const world = await aWorld();
    const stranger = await aLinkPerson(server, 'eve');
    await holder.transaction().execute(async (ending) => {
      await holdWorkspacesAlone(ending, [world.room.workspaceId]);
      const answer = await call(server, 'PUT', REACTS.path(world.message), {
        cookie: stranger.cookie,
      });
      expect(answer.status).toBe(404);
    });
  });
});

describe('integration: what takes messages away by itself, and the workspace’s gate', () => {
  const store = aMemoryStore();
  const { log } = aRecordingLogger();
  /** Long after every message of the test. */
  const later = (): ReturnType<typeof fixedClock> =>
    fixedClock(new Date(server.clock.now().getTime() + 90 * DAY_MS));
  const dependencies = (): Parameters<typeof purgeWorkspace>[0] => ({
    database: pool,
    clock: later(),
    storage: store,
    log,
  });

  test.each([
    {
      name: 'the night’s purge of what is past its time',
      work: async ({ room }: World): Promise<unknown> =>
        await purgeWorkspace(dependencies(), { id: room.workspaceId, retentionDays: 30 }),
    },
    {
      name: 'the erasure of what somebody wrote',
      work: async (world: World): Promise<unknown> =>
        await eraseContent(dependencies(), userOf(world, 'bob'), [world.room.workspaceId]),
    },
  ])('$name waits for an ending with no row in hand', async ({ work }) => {
    const world = await aWorld();
    const words = async (): Promise<string | undefined> =>
      (
        await holder
          .selectFrom('messages')
          .select('content')
          .where('id', '=', world.message)
          .executeTakeFirst()
      )?.content;
    await behindAnEnding(
      world,
      async () => await work(world),
      async () => {
        expect(await words()).toBe('When?');
      },
    );
    expect((await words()) ?? '').toBe('');
  });

  test('a reminder whose time has come waits for an ending with no row in hand', async () => {
    const world = await aWorld();
    await holder
      .insertInto('message_reminders')
      .values({
        user_id: userOf(world, 'ada'),
        workspace_id: world.room.workspaceId,
        channel_id: world.room.channelId,
        message_id: world.message,
        remind_at: server.clock.now(),
        created_at: server.clock.now(),
      })
      .execute();
    let delivered = 0;
    await behindAnEnding(
      world,
      async () => {
        delivered = await deliverReminders({
          database: pool,
          clock: later(),
          bus: PUSH_QUIET_BUS,
          log,
        });
      },
      async (ending) =>
        await sql`select id from message_reminders where message_id = ${world.message} for update nowait`.execute(
          ending,
        ),
    );
    expect(delivered).toBe(1);
  });
});

/**
 * The circle as it was seen: a hand-over has the workspace and wants the account of whom it names, a reaction of theirs holds
 * that and wants the message, an edit holds the message and wants the workspace.
 */
describe('integration: an edit, a reaction to it and an ending at once', () => {
  const statusesOf = async (sent: readonly Promise<Response>[]): Promise<readonly number[]> =>
    (await Promise.all(sent)).map((answer) => answer.status);

  /** Ada owns it and cannot sign in, so an administrator hands it to Carol. */
  const aWorkspaceToHandOver = async (): Promise<{
    readonly world: World;
    readonly admin: Awaited<ReturnType<typeof aLinkPerson>>;
  }> => {
    const world = await aWorld();
    await suspended(holder, userOf(world, 'ada'), server.clock.now());
    await holder
      .insertInto('accounts')
      .values({
        user_id: userOf(world, 'carol'),
        provider_id: 'credential',
        account_id: userOf(world, 'carol'),
        password: 'kept',
      })
      .execute();
    const admin = await aLinkPerson(server, 'root', { administers: true });
    return { world, admin };
  };

  const REACTION: Writer = { ...REACTS, who: 'carol' };

  test('the hand-over stopped between the workspace and the account: each has its turn', async () => {
    const { world, admin } = await aWorkspaceToHandOver();
    const sent: Promise<Response>[] = [];
    await holder.transaction().execute(async (holding) => {
      // The hand-over looks at its administrator between the two.
      await sql`select id from users where id = ${admin.userId} for no key update`.execute(holding);
      sent.push(
        handOver(server, { admin, workspaceId: world.room.workspaceId }, userOf(world, 'carol')),
      );
      await waitingFor(cloned.db, 1);
      sent.push(write(world, EDITS));
      await waitingFor(cloned.db, 2);
      sent.push(write(world, REACTION));
      await waitingFor(cloned.db, 3);
    });
    expect(await statusesOf(sent)).toEqual([200, 200, 200]);
  });

  /** Enough for the old order to fail in the first few. */
  const ROUNDS = 12;

  test('all of them at once, over and over', async () => {
    const failed: string[] = [];
    // The first round that fails says it: each of the others would take the database a second to end.
    for (let round = 0; round < ROUNDS && failed.length === 0; round += 1) {
      const { world, admin } = await aWorkspaceToHandOver();
      const { workspaceId } = world.room;
      const acts: Readonly<Record<string, () => Promise<Response>>> = {
        'the hand-over': () => handOver(server, { admin, workspaceId }, userOf(world, 'carol')),
        'an edit': () => write(world, EDITS),
        'a reaction': () => write(world, REACTION),
        'a pin': () => write(world, { ...PINS, who: 'carol' }),
        'a save': () => write(world, { ...REACTION, path: of('/saved'), body: () => ({}) }),
        'the thread resolved': () => write(world, { ...RESOLVES, who: 'carol' }),
        'the thread followed': () =>
          write(world, { ...REACTION, path: of('/follow'), body: () => ({ following: true }) }),
        'its author’s departure': () =>
          asked(world, 'bob', 'DELETE', `/api/workspaces/${workspaceId}/membership`),
      };
      const answers = await Promise.all(
        Object.entries(acts).map(async ([name, act]) => ({ name, status: (await act()).status })),
      );
      failed.push(
        ...answers
          .filter(({ status }) => status >= 500)
          .map(({ name }) => `${name}, ${String(round)}`),
      );
    }
    expect(failed).toEqual([]);
  }, 60_000);
});
