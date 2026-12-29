/**
 * Items made together (`make-items.ts`) are what makes of one after another leave, row for row: numbers, ranks, labels, values,
 * references, followers, the trail, the notices and the project's line; one that is refused refuses them all, with the words and in
 * the order a make of it alone would; and the statements do not grow with the items.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  sql,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { WORK_ITEMS_PER_PROJECT_MAX } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import { aMakeWorld, anId, makeIn, toMake, type MakeWorld } from '../../../testing/make-world';
import { countStatements } from '../../../testing/statement-counter';
import { person, statusId, typeId } from '../../../testing/trash-world';
import type { ItemToMake } from '../make-items';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** Runs `write` as `who`, takes back what it wrote, and answers what it answered. */
const undone = async <Answer>(
  world: MakeWorld,
  who: string,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyOn(world.db)(async (transaction) => {
    const context = await memberAtWork(transaction, person(world, who).userId, world.workspaceId);
    await sql`savepoint before_the_write`.execute(transaction);
    try {
      const answer = await write(transaction, context);
      // The keys checked at the commit, which never comes here.
      await sql`set constraints all immediate`.execute(transaction);
      return answer;
    } finally {
      await sql`rollback to savepoint before_the_write`.execute(transaction);
    }
  });

/** Each table a make writes, and what of its rows is an id minted for the row alone. */
const WRITTEN: readonly (readonly [table: string, item: string, minted: readonly string[]])[] = [
  ['work_items', 'id', []],
  ['work_item_labels', 'work_item_id', []],
  ['work_item_field_values', 'work_item_id', []],
  ['work_item_field_choices', 'work_item_id', []],
  ['work_item_references', 'source_item_id', []],
  ['work_item_followers', 'item_id', ['created_at']],
  ['audit_log', 'target_id', ['id']],
  ['inbox_entries', 'subject_id', ['id']],
  ['project_events', 'project_id', ['id']],
];

type Left = Readonly<Record<string, readonly string[]>>;

const leftBy = async (
  transaction: Transaction,
  world: MakeWorld,
  items: readonly ItemToMake[],
): Promise<Left> => {
  const left: Record<string, readonly string[]> = {};
  for (const [table, column, minted] of WRITTEN) {
    const ids = table === 'project_events' ? [world.project.id] : items.map(({ id }) => id);
    const { rows } = await sql<Record<string, unknown>>`
      select * from ${sql.table(table)} where ${sql.ref(column)} in (${sql.join(ids)})`.execute(
      transaction,
    );
    left[table] = rows
      .map((row) =>
        JSON.stringify(
          Object.fromEntries(Object.entries(row).filter(([name]) => !minted.includes(name))),
        ),
      )
      .toSorted();
  }
  return left;
};

/** What the items leave when each is made by itself, one after another, and when they are made together. */
const bothWays = async (
  world: MakeWorld,
  items: readonly ItemToMake[],
): Promise<{ readonly alone: Left; readonly together: Left }> => ({
  alone: await undone(world, 'oz', async (transaction, context) => {
    for (const item of items) await makeIn(transaction, context, [item]);
    return await leftBy(transaction, world, items);
  }),
  together: await undone(world, 'oz', async (transaction, context) => {
    const { items: made } = await makeIn(transaction, context, items);
    expect(made.map(({ id }) => id)).toEqual(items.map(({ id }) => id));
    return await leftBy(transaction, world, items);
  }),
});

const inNoProject = (title: string, given: Partial<ItemToMake['input']> = {}): ItemToMake => ({
  id: anId(),
  input: { title, ...given },
});

const naming = (...ids: readonly string[]): Pick<ItemToMake['input'], 'body' | 'bodyFormat'> => ({
  body: ids.map((id) => `[X](purlay:item/${id})`).join(' '),
  bodyFormat: 'markdown',
});

/** `count` items: an epic, stories under it and tasks under those, each with all an item can be given. */
const threeLevels = (world: MakeWorld, count: number): readonly ItemToMake[] => {
  const [bob, mel] = [person(world, 'bob').userId, person(world, 'mel').userId];
  const full = (at: number): Partial<ItemToMake['input']> => ({
    assigneeId: at % 2 === 0 ? bob : mel,
    estimateMinutes: 30 + at,
    labelIds: at % 2 === 0 ? [...world.labels] : [world.labels[1]],
    fieldValues: {
      [world.fields.text]: `Not ${String(at)}`,
      [world.fields.person]: at % 2 === 0 ? mel : bob,
      [world.fields.choice]: [world.options[1], world.options[0]],
    },
    startsOn: '2020-01-01',
    dueOn: '2020-01-02',
  });
  const epic = toMake(world, 'Sürüm', { ...full(0), typeId: typeId(world.project, true) });
  const items = [epic];
  let story = epic;
  for (let at = 1; at < count; at++) {
    const isStory = at % 5 === 1;
    const item = toMake(world, `İş ${String(at)}`, {
      ...full(at),
      ...naming(epic.id),
      parentId: isStory ? epic.id : story.id,
    });
    if (isStory) story = item;
    items.push(item);
  }
  return items;
};

describe('integration: items made together are what they are made one after another', () => {
  const same = (
    name: string,
    of: (world: MakeWorld) => readonly ItemToMake[],
    writes: Readonly<Record<string, number>>,
    /** How many notices a make of each leaves, and one of all of them: a person is told once, however many are theirs. */
    told: { readonly alone: number; readonly together: number } = { alone: 0, together: 0 },
  ): void => {
    test(name, async () => {
      await withRollback(async (db) => {
        const world = await aMakeWorld(db);
        const {
          alone: { inbox_entries: tellings, ...alone },
          together: { inbox_entries: telling, ...together },
        } = await bothWays(world, of(world));
        expect(together).toEqual(alone);
        expect({ alone: tellings?.length, together: telling?.length }).toEqual(told);
        // What is compared is there.
        for (const [table, rows] of Object.entries(writes))
          expect([table, together[table]?.length]).toEqual([table, rows]);
      });
    });
  };

  same(
    'one item',
    (world) => threeLevels(world, 1),
    {
      work_items: 1,
      work_item_labels: 2,
      work_item_field_values: 2,
      work_item_field_choices: 2,
      work_item_followers: 2,
      audit_log: 1,
    },
    { alone: 1, together: 1 },
  );
  same(
    'fifty-one, on three levels, with all an item can be given',
    (world) => threeLevels(world, 51),
    {
      work_items: 51,
      work_item_labels: 77,
      work_item_field_values: 102,
      work_item_field_choices: 102,
      work_item_references: 50,
      work_item_followers: 102,
      audit_log: 51,
      project_events: 1,
    },
    { alone: 51, together: 2 },
  );
  same(
    'two given to one person, and one to who makes it',
    (world) => [
      toMake(world, 'Bir', { assigneeId: person(world, 'bob').userId }),
      toMake(world, 'İki', { assigneeId: person(world, 'bob').userId }),
      toMake(world, 'Üç', { assigneeId: person(world, 'oz').userId }),
    ],
    { work_items: 3, work_item_followers: 5 },
    { alone: 2, together: 1 },
  );
  same(
    'two finished as they are made',
    (world) => [
      toMake(world, 'Bitti', { statusId: statusId(world.project, 'done') }),
      toMake(world, 'O da bitti', { statusId: statusId(world.project, 'done') }),
    ],
    { work_items: 2, project_events: 1 },
  );
  same(
    'in no project',
    (world) => [
      inNoProject('Bir', { assigneeId: person(world, 'mel').userId }),
      inNoProject('İki'),
    ],
    { work_items: 2, work_item_followers: 3 },
    { alone: 1, together: 1 },
  );

  test('the project’s log says once what the whole make did, not each step of it', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const { alone, together } = await bothWays(world, [
        toMake(world, 'Bitti', { statusId: statusId(world.project, 'done') }),
        toMake(world, 'Açık'),
      ]);
      // One at a time the project was finished and reopened on the way; together it never was.
      expect(alone['project_events']).toHaveLength(2);
      expect(together['project_events']).toEqual([]);
      expect({ ...together, project_events: [] }).toEqual({ ...alone, project_events: [] });
    });
  });

  test('the trail and the notices of one make stand in the order of its items', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const people = ['bob', 'mel', 'lena', 'ada', 'gul'].map((name) => person(world, name).userId);
      const items = [...people, ...people].map((assigneeId) =>
        toMake(world, 'Sırada', { assigneeId }),
      );
      const [trail, notices] = await undone(world, 'oz', async (transaction, context) => {
        await makeIn(transaction, context, items);
        const ids = sql.join(items.map(({ id }) => id));
        const read = async (table: string, column: string): Promise<readonly string[]> => {
          const { rows } = await sql<{ of: string }>`
            select ${sql.ref(column)}::text as of from ${sql.table(table)}
            where ${sql.ref(column)}::text in (${ids}) order by id`.execute(transaction);
          return rows.map(({ of }) => of);
        };
        return [await read('audit_log', 'target_id'), await read('inbox_entries', 'subject_id')];
      });
      const given = items.map(({ id }) => id);
      // Each person once, of the first that is theirs.
      expect(notices).toEqual(given.slice(0, people.length));
      expect([...new Set(trail)]).toEqual(given);
    });
  });

  test('a later one may name an earlier one in its words, and an earlier one never a later one or itself', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [first, second] = [toMake(world, 'Bir'), toMake(world, 'İki')];
      const named = [first, { ...second, input: { ...second.input, ...naming(first.id) } }];
      const { alone, together } = await bothWays(world, named);
      expect(together).toEqual(alone);
      expect(together['work_item_references']).toHaveLength(1);
      for (const target of [first.id, second.id])
        expect(
          await refusalOf(world, 'oz', [
            { ...first, input: { ...first.input, ...naming(target) } },
            second,
          ]),
        ).toEqual(['VALIDATION_FAILED', 'body']);
    });
  });

  test('under items that are there and at the top at once, each comes last where it goes', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [here, there] = [toMake(world, 'Burası'), toMake(world, 'Orası')];
      const inside = [here, there].flatMap(({ id }) => [
        toMake(world, 'Var olan', { parentId: id }),
        toMake(world, 'Var olan', { parentId: id }),
      ]);
      await atomicallyOn(db)(async (transaction) => {
        const { userId } = person(world, 'oz');
        const context = await memberAtWork(transaction, userId, world.workspaceId);
        await makeIn(transaction, context, [here, there, ...inside]);
      });
      const { alone, together } = await bothWays(world, [
        toMake(world, 'Bir', { parentId: there.id }),
        toMake(world, 'İki'),
        toMake(world, 'Üç', { parentId: here.id }),
        toMake(world, 'Dört', { parentId: there.id }),
        toMake(world, 'Beş'),
      ]);
      expect(together).toEqual(alone);
    });
  });
});

/** The code a make is refused with, and the field it names. */
const refusalOf = async (
  world: MakeWorld,
  who: string,
  items: readonly ItemToMake[],
): Promise<readonly unknown[]> =>
  await undone(world, who, async (transaction, context): Promise<readonly unknown[]> => [
    (await makeIn(transaction, context, items)).items.length,
  ]).catch((error: unknown) => {
    if (!(error instanceof AppError)) throw error;
    const { code, details } = error.body as {
      readonly code: string;
      readonly details?: { readonly fields?: Readonly<Record<string, string>> };
    };
    return [code, ...Object.keys(details?.fields ?? {})];
  });

describe('integration: what refuses items made together', () => {
  /** What each kind of refusal is asked for with, in the order a make asks: the first of two is said, in one item or in two. */
  const inTheirOrder = (
    world: MakeWorld,
    done: string,
  ): readonly (readonly [refusal: readonly string[], given: Partial<ItemToMake['input']>])[] => {
    const nobody = toMake(world, 'Yok').id;
    return [
      [['VALIDATION_FAILED', 'body'], naming(nobody)],
      [['VALIDATION_FAILED', 'typeId'], { typeId: nobody }],
      [['VALIDATION_FAILED', 'statusId'], { statusId: nobody }],
      [['CONTAINER_DONE'], { parentId: done }],
      [['VALIDATION_FAILED', 'labelIds'], { labelIds: [nobody] }],
      [['VALIDATION_FAILED', 'fieldValues'], { fieldValues: { [world.fields.choice]: [nobody] } }],
    ];
  };

  test('in one item what a make asks first is said first; in several, the first item’s', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const done = toMake(world, 'Bitti', { statusId: statusId(world.project, 'done') });
      await atomicallyOn(db)(async (transaction) => {
        const { userId } = person(world, 'oz');
        await makeIn(transaction, await memberAtWork(transaction, userId, world.workspaceId), [
          done,
        ]);
      });
      const kinds = inTheirOrder(world, done.id);
      for (const [at, [refusal, given]] of kinds.entries()) {
        expect(await refusalOf(world, 'bob', [toMake(world, 'a', given)])).toEqual(refusal);
        for (const [, later] of kinds.slice(at + 1)) {
          expect(
            await refusalOf(world, 'bob', [toMake(world, 'a', { ...later, ...given })]),
          ).toEqual(refusal);
          for (const pair of [
            [given, later],
            [later, given],
          ] as const) {
            const first = kinds.find(([, one]) => one === pair[0])?.[0];
            const items = [toMake(world, 'iyi'), ...pair.map((one) => toMake(world, 'a', one))];
            expect(await refusalOf(world, 'bob', items)).toEqual(first ?? []);
          }
        }
      }
    });
  });

  test('the people and the days of every item are asked before the room, and who may make a stage before a hard limit', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const stranger = person(world, 'stranger').userId;
      const plain = toMake(world, 'iyi');
      await sql`insert into workspace_quotas (workspace_id, kind, limit_value, reason, changed_at)
                values (${world.workspaceId}, 'projects:items', 1, 'test', now())`.execute(db);
      expect(await refusalOf(world, 'bob', [plain])).toEqual([1]);
      expect(await refusalOf(world, 'bob', [plain, toMake(world, 'b')])).toEqual([
        'WORK_ITEMS_LIMIT',
      ]);
      expect(
        await refusalOf(world, 'bob', [plain, toMake(world, 'b', { assigneeId: stranger })]),
      ).toEqual(['VALIDATION_FAILED', 'assigneeId']);
      expect(
        await refusalOf(world, 'bob', [
          plain,
          toMake(world, 'b', { startsOn: '2026-01-02', dueOn: '2026-01-01' }),
        ]),
      ).toEqual(['VALIDATION_FAILED', 'startsOn']);
      await sql`delete from workspace_quotas where workspace_id = ${world.workspaceId}`.execute(db);

      await sql`update project_statuses set wip_limit = 2, wip_mode = 'hard'
                where project_id = ${world.project.id}`.execute(db);
      const three = ['a', 'b', 'c'].map((title) => toMake(world, title));
      expect(await refusalOf(world, 'bob', three.slice(1))).toEqual([2]);
      expect(await refusalOf(world, 'bob', three)).toEqual(['WIP_LIMIT_REACHED']);
      const stage = toMake(world, 'Aşama', { typeId: typeId(world.project, true) });
      expect(await refusalOf(world, 'bob', [stage, ...three])).toEqual(['FORBIDDEN']);
      // A stage is no card: it fills no limit.
      expect(await refusalOf(world, 'lena', [stage, ...three.slice(1)])).toEqual([3]);
    });
  });

  test('a project with one place left takes one of them and not two', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
        select uuidv7(), ${world.workspaceId}, 'dolgu', ${world.project.id}, ${typeId(world.project, false)},
               ${statusId(world.project, 'open')}, n, lpad(to_hex(n), 4, '0') || 'V'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - 1}) as n`.execute(db);
      await sql`update projects set last_item_number = ${WORK_ITEMS_PER_PROJECT_MAX - 1}
                where id = ${world.project.id}`.execute(db);
      const two = [toMake(world, 'a'), toMake(world, 'b')];
      expect(await refusalOf(world, 'bob', two.slice(1))).toEqual([1]);
      expect(await refusalOf(world, 'bob', two)).toEqual(['PROJECT_ITEMS_LIMIT']);
    });
  });

  test('what the first item’s words refuse is said before a project that is gone, or archived', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const nobody = toMake(world, 'Yok').id;
      const elsewhere = { projectId: nobody };
      expect(await refusalOf(world, 'oz', [toMake(world, 'a', elsewhere)])).toEqual([
        'VALIDATION_FAILED',
        'projectId',
      ]);
      expect(
        await refusalOf(world, 'oz', [toMake(world, 'a', { ...elsewhere, ...naming(nobody) })]),
      ).toEqual(['VALIDATION_FAILED', 'body']);
      await sql`update projects set archived_at = now() where id = ${world.project.id}`.execute(db);
      const [plain, wrong] = [toMake(world, 'a'), toMake(world, 'b', naming(nobody))];
      expect(await refusalOf(world, 'oz', [plain, wrong])).toEqual(['PROJECT_ARCHIVED']);
      expect(await refusalOf(world, 'oz', [wrong, plain])).toEqual(['VALIDATION_FAILED', 'body']);
    });
  });

  test('a guest let into projects makes nothing, whoever calls the service for them', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      expect(await refusalOf(world, 'gul', [toMake(world, 'a')])).toEqual(['FORBIDDEN']);
    });
  });

  test('somebody of another workspace is no value of a person field', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const value = { [world.fields.person]: person(world, 'stranger').userId };
      expect(
        await refusalOf(world, 'oz', [
          toMake(world, 'a'),
          toMake(world, 'b', { fieldValues: value }),
        ]),
      ).toEqual(['VALIDATION_FAILED', 'fieldValues']);
    });
  });
});

describe('integration: the statements of a make', () => {
  const statementsOf = async (
    db: Executor,
    of: (world: MakeWorld) => readonly ItemToMake[],
  ): Promise<number> => {
    const world = await aMakeWorld(db);
    return await undone(world, 'oz', async (transaction, context) => {
      const { db: counting, count } = countStatements(transaction);
      await makeIn(counting, context, of(world));
      return count();
    });
  };

  test('one item takes 27, and 33 with an assignee; fifty-one take what six do, 43', async () => {
    await withRollback(async (db) => {
      const alone = await statementsOf(db, (world) => [toMake(world, 'Bir')]);
      const assigned = await statementsOf(db, (world) => [
        toMake(world, 'Bir', { assigneeId: person(world, 'bob').userId }),
      ]);
      const [six, all] = [
        await statementsOf(db, (world) => threeLevels(world, 6)),
        await statementsOf(db, (world) => threeLevels(world, 51)),
      ];
      console.log(`a make: ${JSON.stringify({ alone, assigned, six, all })} statements`);
      expect(alone).toBeLessThanOrEqual(27);
      expect(assigned).toBeLessThanOrEqual(33);
      expect(six).toBeLessThanOrEqual(43);
      expect(all).toBe(six);
    });
  });
});
