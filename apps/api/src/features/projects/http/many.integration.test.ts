/**
 * What the three requests of many work items answer as requests (D-511): who may send one, what refuses a whole one and what one item
 * alone, that one sent again does nothing twice, what an Undo sends, that a person is told once of many, and that the statements do not
 * grow with the items. That each item comes to what its own request comes to is `many-same` and `many-trash`.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { WORK_ITEMS_PER_REQUEST_MAX, messageId, type WorkItem } from '@purlay/types';
import { NOW } from '../../../testing/doubles';
import {
  changeMany,
  deleteMany,
  deletionsOf,
  itemNow,
  outcomes,
  restoreMany,
  standing,
  type ItemChange,
} from '../../../testing/many-world';
import { countStatements } from '../../../testing/statement-counter';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  person,
  statusId,
  typeId,
  type World,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + 90_000 + (tick += 1)));

/** `count` items at the top of the project, by Bob, as rows: a request names up to five hundred. */
const itemRows = async (world: World, count: number): Promise<readonly string[]> => {
  const { rows } = await sql<{ id: string }>`
    insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, depth, rank, created_by)
    select gen_random_uuid(), ${world.workspaceId}::uuid, 'İş ' || n, ${world.project.id}::uuid,
           ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 1000 + n, 1,
           'b' || lpad(n::text, 4, '0') || '1', ${person(world, 'bob').userId}::uuid
      from generate_series(1, ${count}::int) as n
    returning id`.execute(world.db);
  return rows.map(({ id }) => id);
};

const setEach = (ids: readonly string[], set: ItemChange['set']): ItemChange[] =>
  ids.map((itemId) => ({ itemId, set }));

describe('integration: who sends a request of many, and what refuses the whole of it', () => {
  test('a guest is refused before the body is read, a stranger finds no workspace, and nothing changes', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Duran');
      const before = await standing(db, world.workspaceId);
      const requests = [
        ['/work-items/changes', { changes: setEach([item.id], { state: 'done' }) }],
        ['/work-items/deletions', { itemIds: [item.id] }],
        ['/trash/restorations', { deletions: [{ itemId: item.id, deletionId: anId() }] }],
      ] as const;
      for (const [path, body] of requests) {
        expect(code(await world.call('gul', 'POST', path, body))).toEqual([403, 'FORBIDDEN']);
        expect(code(await world.call('gul', 'POST', path, { wrong: 1 }))).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(code(await world.call('stranger', 'POST', path, body))).toEqual([
          404,
          'WORKSPACE_NOT_FOUND',
        ]);
      }
      expect(await standing(db, world.workspaceId)).toEqual(before);
    });
  });

  test('another workspace’s item is not found to a member of both, in either of them', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const other = await aWorld(db);
      const theirs = await anItem(other, 'Öbür yerin');
      await db
        .insertInto('workspace_members')
        .values({
          workspace_id: other.workspaceId,
          user_id: person(world, 'oz').userId,
          role: 'owner',
        })
        .execute();
      const before = await standing(db, other.workspaceId);
      expect(
        outcomes(await changeMany(world, 'oz', setEach([theirs.id], { state: 'done' }))),
      ).toEqual(['WORK_ITEM_NOT_FOUND']);
      expect(outcomes(await deleteMany(world, 'oz', [theirs.id]))).toEqual(['WORK_ITEM_NOT_FOUND']);
      const [gone] = deletionsOf(await deleteMany(other, 'bob', [theirs.id]));
      if (gone === undefined) throw new Error('nothing went');
      expect(outcomes(await restoreMany(world, 'oz', [gone]))).toEqual(['WORK_ITEM_NOT_FOUND']);
      await restoreMany(other, 'bob', [gone]);
      expect((await standing(db, other.workspaceId))['links']).toEqual(before['links']);
      expect((await itemNow(other, theirs.id)).state).toBe('open');
    });
  });

  test('a body the contract does not take is refused whole: none, too many, one twice, two values, and what is not changed here', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id: itemId } = await anItem(world, 'Tek');
      const refused = async (path: string, body: unknown): Promise<void> => {
        expect(code(await world.call('bob', 'POST', path, body))).toEqual([
          400,
          'VALIDATION_FAILED',
        ]);
      };
      const tooMany = Array.from({ length: WORK_ITEMS_PER_REQUEST_MAX + 1 }, anId);
      const set = { priority: 'high' } as const;
      const changes: readonly unknown[] = [
        [],
        setEach(tooMany, set),
        setEach([itemId, itemId], set),
        [{ itemId, set: {} }],
        [{ itemId: 'no-id', set }],
        [{ itemId, set: { title: 'Başka' } }],
        [{ itemId, set: { projectId: null } }],
        [{ itemId, set: { state: 'done', override: { reason: 'öyle' } } }],
        [{ itemId, set: { fieldValues: { [anId()]: 'a', [anId()]: 'b' } } }],
      ];
      for (const each of changes) await refused('/work-items/changes', { changes: each });
      for (const itemIds of [[], tooMany, [itemId, itemId], ['no-id']])
        await refused('/work-items/deletions', { itemIds });
      const gone = { itemId, deletionId: anId() };
      for (const deletions of [
        [],
        tooMany.map((id) => ({ itemId: id, deletionId: id })),
        [gone, gone],
        [{ itemId }],
      ])
        await refused('/trash/restorations', { deletions });
      expect((await itemNow(world, itemId)).priority).toBe('none');
    });
  });
});

describe('integration: a request of changes sent again, and its Undo', () => {
  test('sent again it is as asked already: nothing is written, though the look it was made against is old by then', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const items = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      const changes = items.map(({ id, updatedAt }) => ({
        itemId: id,
        expectedUpdatedAt: updatedAt,
        set: { state: 'done', priority: 'high' } as const,
      }));
      const first = await changeMany(world, 'bob', changes);
      expect(outcomes(first)).toEqual(['changed', 'changed']);
      const after = await standing(db, world.workspaceId);
      const again = await changeMany(world, 'bob', changes);
      expect(again).toEqual(first.map((result) => ({ ...result, outcome: 'unchanged' }) as never));
      expect(await standing(db, world.workspaceId)).toEqual(after);
    });
  });

  test('an Undo sends the values from before with the times it was answered, and leaves alone what somebody changed since', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mel = person(world, 'mel').userId;
      const items = [
        await anItem(world, 'Bir', { assigneeId: mel }),
        await anItem(world, 'İki'),
        await anItem(world, 'Üç'),
      ];
      const results = await changeMany(
        world,
        'bob',
        setEach(
          items.map(({ id }) => id),
          { assigneeId: null, priority: 'urgent' },
        ),
      );
      const [, second] = items;
      await world.call('ada', 'PATCH', `/work-items/${second?.id ?? ''}`, { dueOn: '2026-10-10' });
      const undo = items.map(({ id, assigneeId, priority }, at): ItemChange => {
        const result = results[at];
        if (result === undefined || result.outcome === 'refused') throw new Error('not changed');
        return {
          itemId: id,
          expectedUpdatedAt: result.updatedAt,
          set: { assigneeId, priority },
        };
      });
      expect(outcomes(await changeMany(world, 'bob', undo))).toEqual([
        'changed',
        'WORK_ITEM_CHANGED',
        'changed',
      ]);
      expect(await itemNow(world, items[0]?.id ?? '')).toMatchObject({
        assigneeId: mel,
        priority: 'none',
      });
      expect(await itemNow(world, second?.id ?? '')).toMatchObject({ priority: 'urgent' });
    });
  });

  test('an item somebody else made the same meanwhile is unchanged, so no Undo of this request takes their change back', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Aynı');
      await world.call('ada', 'PATCH', `/work-items/${item.id}`, { priority: 'high' });
      const theirs = await itemNow(world, item.id);
      const [result] = await changeMany(world, 'bob', [
        { itemId: item.id, expectedUpdatedAt: item.updatedAt, set: { priority: 'high' } },
      ]);
      expect(result).toMatchObject({ outcome: 'unchanged', updatedAt: theirs.updatedAt });
      expect((await itemNow(world, item.id)).updatedBy).toBe(person(world, 'ada').userId);
    });
  });

  test('an order alone keeps the item’s time of change, as a single reorder does', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [one, two] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      const [result] = await changeMany(world, 'bob', [{ itemId: two.id, set: { after: null } }]);
      expect(result).toMatchObject({ outcome: 'changed', updatedAt: two.updatedAt });
      expect((await itemNow(world, two.id)).updatedAt).toBe(two.updatedAt);
      expect(one.id).not.toBe(two.id);
    });
  });
});

describe('integration: what a request of many tells and records', () => {
  test('a person given many is told once, with how many more; and once of each kind of news', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mel = person(world, 'mel').userId;
      const ids = await itemRows(world, 40);
      const told = async (): Promise<readonly unknown[]> =>
        await db
          .selectFrom('inbox_entries')
          .select(['kind', 'subject_id', 'params'])
          .where('workspace_id', '=', world.workspaceId)
          .where('user_id', '=', mel)
          .orderBy('id')
          .execute();
      await changeMany(world, 'bob', setEach(ids, { assigneeId: mel }));
      const given = {
        kind: 'work_item_assigned',
        subject_id: ids[0],
        params: { title: 'İş 1', others: 39 },
      };
      expect(await told()).toEqual([expect.objectContaining(given)]);
      await changeMany(world, 'ada', [
        ...setEach(ids.slice(0, 1), { state: 'done' }),
        ...setEach(ids.slice(1, 4), { priority: 'low' }),
      ]);
      const [, finished, ...none] = await told();
      expect(none).toEqual([]);
      // Of one item it says what a single change says.
      expect((finished as { params: object }).params).not.toHaveProperty('others');
    });
  });

  test('one of them given again alone leaves the others told', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mel = person(world, 'mel').userId;
      const ids = await itemRows(world, 5);
      await changeMany(world, 'bob', setEach(ids, { assigneeId: mel }));
      for (const assigneeId of [null, mel])
        expect(
          (await world.call('ada', 'PATCH', `/work-items/${String(ids[0])}`, { assigneeId }))
            .status,
        ).toBe(200);
      const told = await db
        .selectFrom('inbox_entries')
        .select(['subject_id', 'actor_id', 'params'])
        .where('user_id', '=', mel)
        .execute();
      expect(told).toEqual([
        {
          subject_id: ids[0] ?? '',
          actor_id: person(world, 'ada').userId,
          params: { title: 'İş 1', others: 4 },
        },
      ]);
    });
  });

  test('the trail has an entry for each item, naming it and none of its words', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const ids = await itemRows(world, 3);
      await changeMany(world, 'bob', setEach(ids, { state: 'done' }));
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'actor_user_id', 'target_id', 'metadata'])
        .where('workspace_id', '=', world.workspaceId)
        .where('target_id', 'in', ids)
        .execute();
      expect(trail.map((row) => row.target_id).toSorted()).toEqual(ids.toSorted());
      expect(new Set(trail.map((row) => row.actor_user_id))).toEqual(
        new Set([person(world, 'bob').userId]),
      );
      expect(JSON.stringify(trail)).not.toContain('İş ');
    });
  });
});

describe('integration: siblings with no room for a key', () => {
  test('every full set is renumbered and the request is run again, once for all of them', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const stages: WorkItem[] = [];
      for (const title of ['Aşama 1', 'Aşama 2'])
        stages.push(await anItem(world, title, { typeId: typeId(world.project, true) }, 'lena'));
      const changes: ItemChange[] = [];
      for (const stage of stages) {
        const [low, high, between] = [
          await anItem(world, 'Alt', { parentId: stage.id }),
          await anItem(world, 'Üst', { parentId: stage.id }),
          await anItem(world, 'Araya', { parentId: stage.id }),
        ];
        // Two neighbours that tie leave no key between them.
        await db
          .updateTable('work_items')
          .set({ rank: 'b1' })
          .where('id', 'in', [low.id, high.id])
          .execute();
        const [before] = [low.id, high.id].toSorted();
        changes.push({ itemId: between.id, set: { after: before ?? null } });
      }
      expect(outcomes(await changeMany(world, 'bob', changes))).toEqual(['changed', 'changed']);
      expect(outcomes(await changeMany(world, 'bob', changes))).toEqual(['unchanged', 'unchanged']);
    });
  });
});

/** Runs `send` and answers how many statements it took. */
const statementsOf = async (count: () => number, send: () => Promise<unknown>): Promise<number> => {
  const before = count();
  await send();
  return count() - before;
};

/** `times` of every kind of change there is, each with what it is judged against, all of which go through. */
const everyKind = async (world: World, times: number): Promise<readonly ItemChange[]> => {
  const call = async (method: string, path: string, body: unknown, who = 'oz'): Promise<void> => {
    expect((await world.call(who, method, path, body)).status).toBeLessThan(300);
  };
  const [label, text, choice, option] = [anId(), anId(), anId(), anId()];
  await call('POST', `/projects/${world.project.id}/labels`, { id: label, name: 'Acil' });
  await call('POST', `/projects/${world.project.id}/fields`, {
    id: text,
    name: 'Not',
    kind: 'text',
  });
  await call('POST', `/projects/${world.project.id}/fields`, {
    id: choice,
    name: 'Renk',
    kind: 'select',
    options: [{ id: option, name: 'Kırmızı' }],
  });
  await sql`update project_statuses set wip_limit = 90, wip_mode = 'hard'
             where project_id = ${world.project.id} and category = 'done'`.execute(world.db);
  const mel = person(world, 'mel').userId;
  const changes: ItemChange[] = [];
  for (let at = 0; at < times; at += 1) {
    const { stage, task, sub } = await aBranch(world);
    const [blocker, waiting, reopened, given, listed] = [
      await anItem(world, 'Engel'),
      await anItem(world, 'Bekleyen', { assigneeId: mel }),
      await anItem(world, 'Yeniden açılan'),
      await anItem(world, 'Verilen'),
      await anItem(world, 'Sıralanan', { assigneeId: mel }),
    ];
    await call('POST', `/work-items/${blocker.id}/links`, { kind: 'blocks', otherId: waiting.id });
    await call('POST', `/work-items/${reopened.id}/links`, { kind: 'blocks', otherId: given.id });
    await call('PATCH', `/work-items/${reopened.id}`, { state: 'done' });
    changes.push(
      { itemId: blocker.id, set: { state: 'done' } },
      { itemId: reopened.id, set: { state: 'open' } },
      { itemId: given.id, set: { assigneeId: mel, dueOn: '2026-10-10', labelIds: [label] } },
      { itemId: task.id, set: { parentId: null, fieldValues: { [text]: 'Öğle' } } },
      { itemId: sub.id, set: { priority: 'high', fieldValues: { [choice]: option } } },
      { itemId: listed.id, set: { parentId: stage.id, after: null, assigneeId: null } },
    );
  }
  return changes;
};

describe('integration: the statements of a request of many', () => {
  /** What a request of every kind of change takes, of one of each or of many; lower it when it falls. */
  const STATEMENTS_MAX = 79;

  const counted = async (
    db: Executor,
  ): Promise<{ readonly world: World; readonly count: () => number }> => {
    const { db: counting, count } = countStatements(db);
    return { world: await aWorld(counting), count };
  };

  test('a change of every kind takes the same for one of each and for four', async () => {
    await withRollback(async (db) => {
      const takes: number[] = [];
      for (const times of [1, 4]) {
        const { world, count } = await counted(db);
        const changes = await everyKind(world, times);
        takes.push(
          await statementsOf(count, async () => {
            const results = await changeMany(world, 'bob', changes);
            expect(new Set(outcomes(results))).toEqual(new Set(['changed']));
          }),
        );
      }
      const [one, many] = takes;
      expect(many).toBe(one ?? 0);
      expect(one ?? 0).toBeLessThanOrEqual(STATEMENTS_MAX);
      console.log(`changes of every kind: ${String(one)} statements for 6 items and for 24`);
    });
  });

  test('five and five hundred take the same: finished, deleted and put back', async () => {
    await withRollback(async (db) => {
      const takes: number[][] = [];
      for (const items of [5, WORK_ITEMS_PER_REQUEST_MAX]) {
        const { world, count } = await counted(db);
        const ids = await itemRows(world, items);
        let gone: ReturnType<typeof deletionsOf> = [];
        takes.push([
          await statementsOf(count, async () => {
            const results = await changeMany(world, 'bob', setEach(ids, { state: 'done' }));
            expect(new Set(outcomes(results))).toEqual(new Set(['changed']));
          }),
          await statementsOf(count, async () => {
            gone = deletionsOf(await deleteMany(world, 'bob', ids));
          }),
          await statementsOf(count, async () => {
            const results = await restoreMany(world, 'bob', gone);
            expect(new Set(outcomes(results))).toEqual(new Set(['changed']));
          }),
        ]);
      }
      const [five, most] = takes;
      expect(most).toEqual(five ?? []);
      console.log(`finished, deleted, put back: ${String(five)} statements for 5 and for 500`);
    });
  }, 30_000);
});
