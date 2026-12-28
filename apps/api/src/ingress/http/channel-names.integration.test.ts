/**
 * One channel, one name (D-509, #2260), through real requests: creating, renaming and restoring refuse a name another live
 * channel has, by the one rule the database holds, and a pair made before the rule stays as it was.
 *
 * The rule itself, letter by letter, and what the migration does to a pair are
 * `packages/db/src/channel-name-key.integration.test.ts`'s; here each way to a name is held to it. The races are on a cloned
 * database with real connections: a trigger that sleeps holds the window between a request's check and its write open, as in
 * `unique-race.integration.test.ts`.
 *
 * @needs-modules chat
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  withRollback,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { createApp } from './app';
import { fixedClock } from '../../platform/clock';
import { NOW, testDependencies } from '../../testing/doubles';
import { aSignedInUser } from '../../testing/signed-in';
import { aUniqueSlug } from '../../testing/users';

const clock = fixedClock(NOW);

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await sql`
    create function hold_window() returns trigger language plpgsql as
    $$ begin perform pg_sleep(0.3); return new; end $$
  `.execute(cloned.db);
  await sql`create trigger hold before insert or update of name, deleted_at on channels
    for each row execute function hold_window()`.execute(cloned.db);
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface World {
  readonly db: Executor;
  readonly workspaceId: string;
  readonly call: (method: string, path: string, body?: unknown) => Promise<Response>;
  readonly make: (name: string) => Promise<Response>;
  /** Makes it, and answers its id. */
  readonly made: (name: string) => Promise<string>;
  readonly rename: (channelId: string, name: string) => Promise<Response>;
  readonly archive: (channelId: string) => Promise<void>;
  readonly restore: (channelId: string) => Promise<Response>;
  /** Every live channel's name but the one the workspace started with. */
  readonly names: () => Promise<(string | null)[]>;
}

/** A workspace and its owner, who does everything here. */
const aWorld = async (db: Executor): Promise<World> => {
  const app = createApp(testDependencies({ database: db, clock }));
  const owner = await aSignedInUser(db, clock, 'names');
  const call: World['call'] = async (method, path, body) =>
    await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: {
          cookie: owner.cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const slug = aUniqueSlug('names');
  const workspace = await call('POST', '/api/workspaces', { name: slug, slug });
  const workspaceId = ((await workspace.json()) as { id: string }).id;
  const make: World['make'] = async (name) =>
    await call('POST', `/api/workspaces/${workspaceId}/channels`, { name });
  return {
    db,
    workspaceId,
    call,
    make,
    made: async (name): Promise<string> => {
      const response = await make(name);
      expect(response.status).toBe(201);
      return ((await response.json()) as { id: string }).id;
    },
    rename: async (channelId, name) => await call('PATCH', `/api/channels/${channelId}`, { name }),
    archive: async (channelId): Promise<void> => {
      expect((await call('DELETE', `/api/channels/${channelId}`)).status).toBe(204);
    },
    restore: async (channelId) => await call('POST', `/api/channels/${channelId}/restore`),
    names: async () =>
      (
        await db
          .selectFrom('channels')
          .select('name')
          .where('workspace_id', '=', workspaceId)
          .where('name', '!=', 'general')
          .where('deleted_at', 'is', null)
          .orderBy('name')
          .execute()
      ).map((row) => row.name),
  };
};

/** `Özet` and `özet`, both live, as migration 0141 leaves a pair it found: the later one keeps its name beside the first. */
const anOldPair = async (
  world: World,
): Promise<{ readonly first: string; readonly second: string }> => {
  const first = await world.made('Özet');
  const second = await world.made('later');
  await world.db
    .updateTable('channels')
    .set({ name: 'özet', kept_name: 'özet' })
    .where('id', '=', second)
    .execute();
  return { first, second };
};

const keptName = async (db: Executor, channelId: string): Promise<string | null> =>
  (
    await db
      .selectFrom('channels')
      .select('kept_name')
      .where('id', '=', channelId)
      .executeTakeFirstOrThrow()
  ).kept_name;

const refused = async (response: Response): Promise<void> => {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { code: 'CHANNEL_NAME_TAKEN' } });
};

/** Each a name and another way to write it: the letter's case, its composition, and the four i's. */
const ONE_NAME: readonly (readonly [string, string])[] = [
  ['Özet-x', 'özet-x'],
  ['çakışma-x', 'Çakışma-x'],
  ['özet', 'özet'.normalize('NFD')],
  ['İzler', 'izler'],
  ['IŞIK', 'ışık'],
  ['INFO', 'info'],
];

describe('integration: a channel’s name is one name however it is written', () => {
  test('creating refuses it, whichever was first', async () => {
    await withRollback(async (db) => {
      for (const [one, other] of ONE_NAME)
        for (const [first, second] of [
          [one, other],
          [other, one],
        ] as const) {
          const world = await aWorld(db);
          await world.made(first);
          await refused(await world.make(second));
        }
    });
  });

  test('renaming refuses it, and a channel may write its own name another way', async () => {
    await withRollback(async (db) => {
      for (const [first, second] of ONE_NAME) {
        const world = await aWorld(db);
        const channelId = await world.made(first);
        const other = await world.made('other');
        await refused(await world.rename(other, second));
        expect((await world.rename(channelId, second)).status).toBe(200);
      }
    });
  });

  test('an old twin stored with its marks apart may send its own name back, and is no change', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { second } = await anOldPair(world);
      const apart = 'özet'.normalize('NFD');
      await db
        .updateTable('channels')
        .set({ name: apart, kept_name: apart })
        .where('id', '=', second)
        .execute();
      expect((await world.rename(second, apart)).status).toBe(200);
      const withTopic = await world.call('PATCH', `/api/channels/${second}`, {
        name: apart,
        topic: 'Günün özeti',
      });
      expect(withTopic.status).toBe(200);
      expect(await world.names()).toContain(apart);
      expect(await keptName(db, second)).toBe(apart);
      // Composed, it is another spelling, and that one is the first channel's.
      await refused(await world.rename(second, 'özet'));
    });
  });

  test('restoring refuses it, and the channel stays archived', async () => {
    await withRollback(async (db) => {
      for (const [first, second] of ONE_NAME) {
        const world = await aWorld(db);
        const channelId = await world.made(first);
        await world.archive(channelId);
        await world.made(second);
        await refused(await world.restore(channelId));
        expect(await world.names()).toHaveLength(1);
      }
    });
  });

  test('letters that are not one letter make two names, as c and ç do', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const name of ['calisma', 'çalışma', 'strasse', 'straße', '🚀', '🚀🚀'])
        await world.made(name);
      expect(await world.names()).toHaveLength(6);
    });
  });

  test('a name is stored composed, so writing it decomposed again changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const channelId = await world.made('çalışma'.normalize('NFD'));
      expect(await world.names()).toEqual(['çalışma'.normalize('NFC')]);
      const other = await world.made('other');
      expect((await world.rename(other, 'öteki'.normalize('NFD'))).status).toBe(200);
      expect(await world.names()).toEqual(
        ['çalışma', 'öteki'].map((name) => name.normalize('NFC')),
      );

      expect((await world.rename(channelId, 'çalışma'.normalize('NFD'))).status).toBe(200);
      const renames = await db
        .selectFrom('audit_log')
        .select('target_id')
        .where('workspace_id', '=', world.workspaceId)
        .where('action', '=', 'channel.renamed')
        .execute();
      expect(renames).toEqual([{ target_id: other }]);
    });
  });
});

describe('integration: a pair of one name made before the rule', () => {
  test('both stay as they are and are used, and nobody joins them', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { first, second } = await anOldPair(world);
      for (const channelId of [first, second])
        expect(
          (await world.call('PATCH', `/api/channels/${channelId}`, { topic: 'in use' })).status,
        ).toBe(200);
      for (const name of ['Özet', 'özet', 'ÖZET']) await refused(await world.make(name));
      expect(await world.names()).toEqual(['Özet', 'özet']);
    });
  });

  test('neither takes another spelling of the name while the other has it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { first, second } = await anOldPair(world);
      await refused(await world.rename(first, 'ÖZET'));
      await refused(await world.rename(second, 'ÖZET'));
      await refused(await world.rename(second, 'Özet'));
    });
  });

  test('with the first renamed or archived, the second still has the name, and nobody else takes it', async () => {
    await withRollback(async (db) => {
      const renamed = await aWorld(db);
      const { first, second } = await anOldPair(renamed);
      expect((await renamed.rename(first, 'rapor')).status).toBe(200);
      await refused(await renamed.make('ÖZET'));
      expect((await renamed.rename(second, 'ÖZET')).status).toBe(200);
      expect(await keptName(db, second)).toBeNull();

      const archived = await aWorld(db);
      const pair = await anOldPair(archived);
      await archived.archive(pair.first);
      await refused(await archived.make('ÖZET'));
      await refused(await archived.restore(pair.first));
    });
  });

  test('the second, archived and brought back, is a channel like any other', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { first, second } = await anOldPair(world);
      await world.archive(second);
      await refused(await world.restore(second));
      expect((await world.rename(first, 'rapor')).status).toBe(200);
      expect((await world.restore(second)).status).toBe(204);
      expect(await keptName(db, second)).toBeNull();
    });
  });
});

describe('integration: two requests for one name at once, written two ways', () => {
  /** One of the two is done and the other told the name is taken, whichever came first. */
  const oneWins = async (asked: readonly Promise<Response>[], done: number): Promise<void> => {
    const answers = await Promise.all(asked);
    expect(answers.map((answer) => answer.status).sort()).toEqual([done, 409]);
    await refused(answers.find((answer) => answer.status === 409)!);
  };

  test('two creations', async () => {
    const world = await aWorld(cloned.db);
    await oneWins([world.make('Özet'), world.make('özet')], 201);
    expect(await world.names()).toHaveLength(1);
  });

  test('two renames', async () => {
    const world = await aWorld(cloned.db);
    const [first, second] = [await world.made('one'), await world.made('two')];
    await oneWins([world.rename(first, 'İzler'), world.rename(second, 'izler')], 200);
  });

  test('two restores', async () => {
    const world = await aWorld(cloned.db);
    const first = await world.made('Özet');
    await world.archive(first);
    const second = await world.made('özet');
    await world.archive(second);
    await oneWins([world.restore(first), world.restore(second)], 204);
    expect(await world.names()).toHaveLength(1);
  });

  test('the second of an old pair restored while the name is taken anew', async () => {
    const world = await aWorld(cloned.db);
    const { first, second } = await anOldPair(world);
    await world.archive(first);
    await world.archive(second);
    const answers = await Promise.all([world.restore(second), world.make('ÖZET')]);
    expect(answers.map((answer) => answer.ok).sort()).toEqual([false, true]);
    await refused(answers.find((answer) => !answer.ok)!);
    expect(await world.names()).toHaveLength(1);
  });
});
