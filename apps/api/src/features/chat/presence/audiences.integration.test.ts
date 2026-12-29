/**
 * Who hears of many people at once (D-136), against the database. Held to the rule as it reads for one person: the
 * oracle below is that rule, one statement a person, and telling them together must reach exactly the same listeners
 * with exactly the same people, whatever kind each is. And what it costs does not grow with the square of the people.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { PRESENCE_CHANGES_MAX, type PresenceChange, type ServerFrame } from '@purlay/types';
import { aMovableClock } from '../../../testing/doubles';
import { userTopic, type EventBus } from '../../../platform/events';
import { createLogger } from '../../../platform/logging';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { channelAudienceQuery } from '../channels/guard';
import { announcePresence } from './presence';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = aMovableClock(new Date('2026-10-14T12:00:00.000Z'));
const log = createLogger({ level: 'silent' });
const LONG_AGO = new Date('2026-01-01T00:00:00.000Z');

/** Everybody who may hear of one person, read for that person alone. */
const oneByOne = async (executor: Executor, userId: string): Promise<readonly string[]> => {
  const shared = executor
    .selectFrom('channel_members as speaker')
    .innerJoin('channels as shared_channel', 'shared_channel.id', 'speaker.channel_id')
    .select('speaker.channel_id')
    .where('speaker.user_id', '=', userId)
    .where('shared_channel.workspace_id', '=', sql.ref<string>('everyone.workspace_id'))
    .where(
      'speaker.user_id',
      'in',
      channelAudienceQuery(executor, sql.ref<string>('shared_channel.id')),
    )
    .where((eb) =>
      eb.exists(
        channelAudienceQuery(executor, sql.ref<string>('shared_channel.id')).where(
          'users.id',
          '=',
          sql.ref<string>('everyone.user_id'),
        ),
      ),
    );
  const rows = await executor
    .selectFrom('workspace_members as mine')
    .innerJoin('workspaces', 'workspaces.id', 'mine.workspace_id')
    .innerJoin('workspace_members as everyone', 'everyone.workspace_id', 'mine.workspace_id')
    .select('everyone.user_id')
    .distinct()
    .where('mine.user_id', '=', userId)
    .where('everyone.user_id', '<>', userId)
    .where('workspaces.deleted_at', 'is', null)
    .where((eb) => eb.or([eb('everyone.access_kind', '=', 'member'), eb.exists(shared)]))
    .execute();
  return rows.map((row) => row.user_id);
};

const aWorkspace = async (db: Executor): Promise<string> =>
  (
    await db
      .insertInto('workspaces')
      .values({ name: 'Audience', slug: aUniqueSlug('audience') })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

const aPerson = async (db: Executor, name: string): Promise<string> =>
  (await aUserRow(db, name)).userId;

const join = async (
  db: Executor,
  workspaceId: string,
  userIds: readonly string[],
): Promise<void> => {
  await db
    .insertInto('workspace_members')
    .values(userIds.map((user_id) => ({ workspace_id: workspaceId, user_id, role: 'member' })))
    .execute();
};

const asGuest = async (
  db: Executor,
  workspaceId: string,
  userId: string,
  { expired = false, chat = true } = {},
): Promise<void> => {
  await db
    .insertInto('workspace_members')
    .values({
      workspace_id: workspaceId,
      user_id: userId,
      role: 'member',
      access_kind: 'guest',
      guest_since: LONG_AGO,
      guest_expires_at: expired ? new Date(Date.now() - 60_000) : null,
      guest_modules: chat ? ['chat'] : ['projects'],
    })
    .execute();
};

const aChannel = async (
  db: Executor,
  workspaceId: string,
  type: 'public' | 'private',
  userIds: readonly string[],
  { archived = false } = {},
): Promise<void> => {
  const { id } = await db
    .insertInto('channels')
    .values({
      workspace_id: workspaceId,
      name: aUniqueSlug('room'),
      type,
      deleted_at: archived ? LONG_AGO : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('channel_members')
    .values(userIds.map((user_id) => ({ channel_id: id, user_id, joined_at: LONG_AGO })))
    .execute();
};

/** Every kind of person the rule tells apart, over two workspaces and a deleted one. */
const everyKind = async (db: Executor): Promise<Readonly<Record<string, string>>> => {
  const names = [
    'owner',
    'member',
    'both',
    'suspended',
    'erased',
    'publicGuest',
    'privateGuest',
    'loneGuest',
    'expiredGuest',
    'otherModuleGuest',
    'archivedGuest',
    'guestOfTwo',
    'colleague',
    'quiet',
    'elsewhere',
    'gone',
    'stranger',
  ] as const;
  const id = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await aPerson(db, name)] as const)),
  ) as Record<(typeof names)[number], string>;
  const first = await aWorkspace(db);
  const second = await aWorkspace(db);
  const deleted = await aWorkspace(db);
  await join(db, first, [id.owner, id.member, id.both, id.suspended, id.erased, id.quiet]);
  await asGuest(db, first, id.publicGuest);
  await asGuest(db, first, id.privateGuest);
  await asGuest(db, first, id.loneGuest);
  await asGuest(db, first, id.expiredGuest, { expired: true });
  await asGuest(db, first, id.otherModuleGuest, { chat: false });
  await asGuest(db, first, id.archivedGuest);
  await asGuest(db, first, id.guestOfTwo);
  await join(db, second, [id.both, id.colleague, id.elsewhere]);
  await asGuest(db, second, id.guestOfTwo);
  await join(db, deleted, [id.owner, id.gone]);
  await aChannel(db, first, 'public', [
    id.owner,
    id.publicGuest,
    id.expiredGuest,
    id.otherModuleGuest,
    id.suspended,
    id.erased,
    id.guestOfTwo,
  ]);
  await aChannel(db, first, 'private', [id.member, id.privateGuest, id.publicGuest]);
  await aChannel(db, first, 'private', [id.loneGuest]);
  await aChannel(db, first, 'private', [id.quiet, id.archivedGuest], { archived: true });
  await aChannel(db, second, 'private', [id.colleague, id.guestOfTwo]);
  await db
    .updateTable('users')
    .set({ suspended_at: LONG_AGO })
    .where('id', '=', id.suspended)
    .execute();
  await db.updateTable('users').set({ deleted_at: LONG_AGO }).where('id', '=', id.erased).execute();
  await db
    .updateTable('workspaces')
    .set({ deleted_at: LONG_AGO })
    .where('id', '=', deleted)
    .execute();
  return id;
};

const online = (userId: string): PresenceChange => ({
  userId,
  online: true,
  away: false,
  version: 1,
});

interface Told {
  readonly listenerId: string;
  readonly changes: readonly PresenceChange[];
}

const tell = async (db: Executor, userIds: readonly string[]): Promise<readonly Told[]> => {
  const told: Told[] = [];
  const bus: EventBus = {
    publish: (topic, frame: ServerFrame): Promise<void> => {
      if (frame.event === 'PRESENCE') {
        told.push({ listenerId: topic.slice(userTopic('').length), changes: frame.data.changes });
      }
      return Promise.resolve();
    },
    subscribe: () => false,
    unsubscribe: () => undefined,
    forget: () => undefined,
  };
  await announcePresence({ database: db, bus, clock, log }, userIds.map(online));
  return told;
};

/** Listener to the sorted people they heard of. */
const heard = (told: readonly Told[]): Record<string, string[]> =>
  Object.fromEntries(
    told.map(({ listenerId, changes }) => [listenerId, changes.map((c) => c.userId).sort()]),
  );

const expected = async (
  db: Executor,
  speakers: readonly string[],
): Promise<Record<string, string[]>> => {
  const listeners = new Map<string, Set<string>>();
  for (const speaker of speakers) {
    for (const listener of [...(await oneByOne(db, speaker)), speaker]) {
      const theirs = listeners.get(listener) ?? new Set<string>();
      listeners.set(listener, theirs.add(speaker));
    }
  }
  return Object.fromEntries(
    [...listeners].map(([listener, theirs]) => [listener, [...theirs].sort()]),
  );
};

describe('integration: who hears of many people at once', () => {
  test('exactly who hears of each by themselves, for every kind of person', async () => {
    await withRollback(async (db) => {
      const id = await everyKind(db);
      const everybody = Object.values(id);
      expect(heard(await tell(db, everybody))).toEqual(await expected(db, everybody));
      for (const speaker of everybody) {
        expect(heard(await tell(db, [speaker]))).toEqual(await expected(db, [speaker]));
      }
      // The rule is not empty of the cases it is there for.
      const all = heard(await tell(db, everybody));
      expect(all[id['loneGuest'] ?? '']).toEqual([id['loneGuest'] ?? '']);
      expect(all[id['publicGuest'] ?? '']).toContain(id['owner'] ?? '');
      expect(all[id['publicGuest'] ?? '']).not.toContain(id['quiet'] ?? '');
      expect(all[id['guestOfTwo'] ?? '']).toContain(id['colleague'] ?? '');
      expect(all[id['both'] ?? '']).toContain(id['elsewhere'] ?? '');
      expect(all[id['member'] ?? '']).not.toContain(id['elsewhere'] ?? '');
    });
  });

  test('each listener is told in one frame, and what it costs grows with the people, not their square', async () => {
    const cost = async (
      size: number,
    ): Promise<{ frames: number; statements: number; rows: number }> => {
      let result = { frames: 0, statements: 0, rows: 0 };
      await withRollback(async (db) => {
        const workspace = await aWorkspace(db);
        const people = await Promise.all(
          Array.from({ length: size }, (_, at) => aPerson(db, `p${String(at)}`)),
        );
        await join(db, workspace, people);
        const guest = await aPerson(db, 'guest');
        await asGuest(db, workspace, guest);
        await aChannel(db, workspace, 'public', [...people, guest]);
        let statements = 0;
        let rows = 0;
        const counted = db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: (args) => {
            statements += 1;
            rows += args.result.rows.length;
            return Promise.resolve(args.result);
          },
        });
        const told = await tell(counted, people);
        result = { frames: told.length, statements, rows };
      });
      return result;
    };
    const small = await cost(10);
    const large = await cost(40);
    expect(small.frames).toBe(11);
    expect(large.frames).toBe(41);
    expect(large.statements).toBe(small.statements);
    // Four times the people: about four times the rows, where the square would be sixteen.
    expect(large.rows).toBeLessThanOrEqual(small.rows * 4);
  });

  test('more changes than a frame holds are told in several, none lost', async () => {
    await withRollback(async (db) => {
      const workspace = await aWorkspace(db);
      const listener = await aPerson(db, 'listener');
      const rows = Array.from({ length: PRESENCE_CHANGES_MAX + 1 }, () => ({
        id: crypto.randomUUID(),
        slug: aUniqueSlug('many'),
      }));
      await db
        .insertInto('users')
        .values(
          rows.map(({ id, slug }) => ({
            id,
            username: slug,
            email: `${slug}@example.test`,
            display_name: slug,
          })),
        )
        .execute();
      await join(db, workspace, [listener, ...rows.map((row) => row.id)]);
      const told = await tell(
        db,
        rows.map((row) => row.id),
      );
      const theirs = told.filter((frame) => frame.listenerId === listener);
      expect(theirs.map((frame) => frame.changes.length)).toEqual([PRESENCE_CHANGES_MAX, 1]);
      expect(new Set(theirs.flatMap((frame) => frame.changes.map((c) => c.userId))).size).toBe(
        PRESENCE_CHANGES_MAX + 1,
      );
    });
  });
});
