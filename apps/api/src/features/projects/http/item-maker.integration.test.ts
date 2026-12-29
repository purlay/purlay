/**
 * Whose the items a worker makes for somebody are, and what is written in their name (`item-maker.ts`, D-521): theirs while they may
 * act here, nobody's once they have left, are a guest, are suspended or were erased, and made all the same; and never done by them.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { AppError } from '../../../platform/errors';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import {
  aMakeWorld,
  aDefinition,
  anId,
  makeForAbsent,
  makeOfDefinition,
  makeIn,
  toMake,
  type MakeWorld,
} from '../../../testing/make-world';
import { countStatements } from '../../../testing/statement-counter';
import { person, typeId } from '../../../testing/trash-world';
import { aUniqueSlug } from '../../../testing/users';
import type { GivenItem } from '../item-maker';
import type { ItemToMake } from '../make-items';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** One transaction of a worker's, which goes through the workspace's gate as every write there does (`lock-order.ts`). */
const byWorker = async <Answer>(
  world: MakeWorld,
  work: (transaction: Transaction) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyOn(world.db)(async (transaction) => {
    await holdWorkspace(transaction, world.workspaceId);
    return await work(transaction);
  });

/** What a make wrote of its items that can name a person. */
const namedIn = async (
  db: Executor,
  world: MakeWorld,
  itemIds: readonly string[],
): Promise<Readonly<Record<string, unknown>>> => {
  const items = await db
    .selectFrom('work_items')
    .select(['created_by', 'updated_by'])
    .where('id', 'in', itemIds)
    .execute();
  const followers = await db
    .selectFrom('work_item_followers')
    .select('user_id')
    .where('item_id', 'in', itemIds)
    .execute();
  const references = await db
    .selectFrom('work_item_references')
    .select('referenced_by')
    .where('source_item_id', 'in', itemIds)
    .execute();
  const trail = await db
    .selectFrom('audit_log')
    .select(['action', 'actor_user_id', 'metadata'])
    .where('target_id', 'in', itemIds)
    .execute();
  const log = await db
    .selectFrom('project_events')
    .select('actor_id')
    .where('project_id', '=', world.project.id)
    .execute();
  return { items, followers, references, trail, log: [...new Set(log.map((e) => e.actor_id))] };
};

/** Items that lead a make to write in every place a name can stand: one refers to another, and is overdue already, which the project's health takes. */
const twoOfThem = (world: MakeWorld): readonly [ItemToMake, ItemToMake] => {
  const trail = { repeat: '0198c000-0000-7000-8000-000000000001' };
  const first = toMake(world, 'Haftalık rapor');
  const second = toMake(world, 'Ek', {
    parentId: first.id,
    startsOn: '2020-01-01',
    dueOn: '2020-01-02',
    body: `[X](purlay:item/${first.id})`,
    bodyFormat: 'markdown',
  });
  return [
    { ...first, trail },
    { ...second, trail },
  ];
};

/** Each reason somebody may no longer act in the workspace, as the core leaves it. */
const GONE: readonly (readonly [
  string,
  (db: Executor, world: MakeWorld, userId: string) => Promise<unknown>,
])[] = [
  [
    'left or was removed',
    (db, world, userId): Promise<unknown> =>
      db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', userId)
        .execute(),
  ],
  [
    'left, and is a member of another workspace still',
    async (db, world, userId): Promise<unknown> => {
      const other = await db
        .insertInto('workspaces')
        .values({ name: 'Başka', slug: aUniqueSlug('other') })
        .returning('id')
        .executeTakeFirstOrThrow();
      return await db
        .updateTable('workspace_members')
        .set({ workspace_id: other.id })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', userId)
        .execute();
    },
  ],
  [
    'is suspended',
    (db, _, userId): Promise<unknown> =>
      db.updateTable('users').set({ suspended_at: new Date() }).where('id', '=', userId).execute(),
  ],
  [
    'was erased',
    (db, _, userId): Promise<unknown> =>
      db.updateTable('users').set({ deleted_at: new Date() }).where('id', '=', userId).execute(),
  ],
  [
    'is a guest now, let into projects',
    (db, world, userId): Promise<unknown> =>
      db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: ['projects'] })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', userId)
        .execute(),
  ],
];

describe('integration: items made for somebody who is not there', () => {
  test('they are the owner’s, who follows them; and nobody did it', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { userId: bob } = person(world, 'bob');
      const items = twoOfThem(world);
      await byWorker(world, async (transaction) => {
        await makeForAbsent(transaction, world, bob, items);
      });
      const written = {
        action: 'work_item.created',
        actor_user_id: null,
        metadata: items[0].trail,
      };
      expect(
        await namedIn(
          db,
          world,
          items.map(({ id }) => id),
        ),
      ).toEqual({
        items: [
          { created_by: bob, updated_by: null },
          { created_by: bob, updated_by: null },
        ],
        followers: [{ user_id: bob }, { user_id: bob }],
        references: [{ referenced_by: null }],
        trail: [written, written],
        log: [null],
      });
    });
  });

  for (const [what, goes] of GONE)
    test(`one who ${what}: the items are made, and nothing in their name`, async () => {
      await withRollback(async (db) => {
        const world = await aMakeWorld(db);
        const { userId: bob } = person(world, 'bob');
        await goes(db, world, bob);
        const items = twoOfThem(world);
        await byWorker(world, async (transaction) => {
          await makeForAbsent(transaction, world, bob, items);
        });
        const written = await namedIn(
          db,
          world,
          items.map(({ id }) => id),
        );
        expect(written).toMatchObject({
          items: [
            { created_by: null, updated_by: null },
            { created_by: null, updated_by: null },
          ],
          followers: [],
        });
        expect(JSON.stringify(written)).not.toContain(bob);
      });
    });

  test('for nobody: nobody’s, and only whom they are given to follows them', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { userId: mel } = person(world, 'mel');
      const item = toMake(world, 'Yedek al', { assigneeId: mel });
      await byWorker(world, async (transaction) => {
        await makeForAbsent(transaction, world, null, [item]);
      });
      expect(await namedIn(db, world, [item.id])).toMatchObject({
        items: [{ created_by: null, updated_by: null }],
        followers: [{ user_id: mel }],
      });
    });
  });

  test('the worker tells whom they are given to, its owner too, and only of those that are given', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [bob, mel] = [person(world, 'bob').userId, person(world, 'mel').userId];
      const items = [
        toMake(world, 'Bir', { assigneeId: bob }),
        toMake(world, 'İki'),
        toMake(world, 'Üç', { assigneeId: mel }),
      ];
      const told: (readonly GivenItem[])[] = [];
      await byWorker(world, async (transaction) => {
        await makeForAbsent(transaction, world, bob, items, (_, given) => {
          told.push(given);
          return Promise.resolve([]);
        });
      });
      expect(told).toEqual([
        [
          { id: items[0]?.id ?? '', title: 'Bir', assigneeId: bob },
          { id: items[2]?.id ?? '', title: 'Üç', assigneeId: mel },
        ],
      ]);
    });
  });

  test('what a definition says is made under an item, its days counted from the day given and not from today', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { userId: bob } = person(world, 'bob');
      const above = toMake(world, 'Raporlar');
      const id = anId();
      const { items } = await byWorker(world, async (transaction) => {
        await makeForAbsent(transaction, world, bob, [above]);
        return await makeOfDefinition(
          transaction,
          world,
          bob,
          aDefinition(world, { startOffsetDays: 0, dueOffsetDays: 4 }),
          { id, day: '2031-03-31', parentId: above.id },
        );
      });
      expect(items).toMatchObject([
        { id, parentId: above.id, createdBy: bob, startsOn: '2031-03-31', dueOn: '2031-04-04' },
      ]);
    });
  });

  test('one that holds others is made for a member, whom a request of their own refuses', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { userId: bob } = person(world, 'bob');
      const epic = (): ItemToMake =>
        toMake(world, 'Sürüm', { typeId: typeId(world.project, true) });
      const refusal = await atomicallyOn(db)(async (transaction) => {
        const context = await memberAtWork(transaction, bob, world.workspaceId);
        await makeIn(transaction, context, [epic()]);
      }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
      expect(refusal).toBe('FORBIDDEN');
      const { items } = await byWorker(
        world,
        async (transaction) => await makeForAbsent(transaction, world, bob, [epic()]),
      );
      expect(items).toHaveLength(1);
    });
  });

  test('it takes three statements more than a member’s own make: the owner held in two, and asked about in one', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { userId: bob } = person(world, 'bob');
      const [own, absent, nobodys] = await atomicallyOn(db)(async (transaction) => {
        const context = await memberAtWork(transaction, bob, world.workspaceId);
        const counted = async (
          make: (counting: typeof transaction) => Promise<unknown>,
        ): Promise<number> => {
          const { db: counting, count } = countStatements(transaction);
          await make(counting);
          return count();
        };
        return [
          await counted((counting) => makeIn(counting, context, [toMake(world, 'Bir')])),
          await counted((counting) => makeForAbsent(counting, world, bob, [toMake(world, 'İki')])),
          await counted((counting) => makeForAbsent(counting, world, null, [toMake(world, 'Üç')])),
        ];
      });
      console.log(`a make: ${JSON.stringify({ own, absent, nobodys })} statements`);
      expect(absent).toBe(own + 3);
      // Nobody follows what is nobody's and given to nobody.
      expect(nobodys).toBe(own - 1);
    });
  });
});
