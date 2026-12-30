/**
 * A project's items that repeat, through HTTP (D-521): who reads and who sets, changes, pauses and deletes them, which day is next
 * after each, what one names that is gone, the limits, and what the item itself says. Every request is the real application's, on the
 * harness's rolled-back transaction, at a moment the test gives: 9 September 2026 is a Wednesday.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  ITEM_REPEATS_PER_WORKSPACE_MAX,
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  ItemRepeat,
  ItemRepeats,
  WorkItemRead,
  messageId,
  type ItemRepeatRule,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { countStatements } from '../../../testing/statement-counter';
import {
  aWorld,
  anItem,
  code,
  deleted,
  person,
  statusId,
  typeId,
  type Answer,
  type World,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

const DAILY: ItemRepeatRule = { unit: 'day', every: 1 };
const MONDAYS: ItemRepeatRule = { unit: 'week', every: 1, weekdays: [1] };

/** A request at noon of a day, UTC, so it is that day in every zone a test uses unless it gives a moment of its own. */
const on =
  (world: World) =>
  async (
    moment: string,
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> => {
    const clock = fixedClock(new Date(moment.includes('T') ? moment : `${moment}T12:00:00.000Z`));
    const response = await createApp(
      testDependencies({ database: world.db, clock, composition }),
    ).handle(
      new Request(`https://purlay.test${world.base}${path}`, {
        method,
        headers: {
          cookie: person(world, who).cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: null,
      retryAfter: null,
    };
  };

/** The fields a `400` names. */
const fieldsOf = (answer: Answer): readonly string[] =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } } | null)?.error
      ?.details?.fields ?? {},
  );

const repeatsOf = (world: World, project = world.project.id): string =>
  `/projects/${project}/item-repeats`;

/** An item set to repeat on 9 September 2026, by a member. */
const aRepeat = async (
  world: World,
  given: Record<string, unknown> = {},
  who = 'bob',
  day = '2026-09-09',
): Promise<ItemRepeat> => {
  const fromItemId = given['fromItemId'] ?? (await anItem(world, 'Haftalık rapor', {}, 'lena')).id;
  const answer = await on(world)(day, who, 'POST', repeatsOf(world), {
    id: anId(),
    rule: DAILY,
    ...given,
    fromItemId,
  });
  expect(code(answer)).toEqual([201, undefined]);
  expect(Value.Check(ItemRepeat, answer.body)).toBe(true);
  return answer.body as ItemRepeat;
};

/** A change of the repeat as it was read. */
const change = async (
  world: World,
  repeat: ItemRepeat,
  given: Record<string, unknown>,
  day = '2026-09-09',
  who = 'bob',
): Promise<Answer> =>
  await on(world)(day, who, 'PATCH', `${repeatsOf(world)}/${repeat.id}`, {
    expectedUpdatedAt: repeat.updatedAt,
    ...given,
  });

const changed = async (
  world: World,
  repeat: ItemRepeat,
  given: Record<string, unknown>,
  day?: string,
  who?: string,
): Promise<ItemRepeat> => {
  const answer = await change(world, repeat, given, day, who);
  expect(code(answer)).toEqual([200, undefined]);
  return answer.body as ItemRepeat;
};

const daysMade = async (db: Executor, repeatId: string): Promise<readonly unknown[]> =>
  (
    await db
      .selectFrom('project_item_repeat_runs')
      .select((row) => [row.cast<string>(row.ref('occurs_on'), 'text').as('day'), 'item_id'])
      .where('repeat_id', '=', repeatId)
      .orderBy('occurs_on')
      .execute()
  ).map(({ day, item_id }) => [day, item_id]);

/** The worker's part, which is not here yet: the day is made, and the next one is what it says. */
const madeOn = async (world: World, repeatId: string, day: string, next: string): Promise<void> => {
  await world.db
    .insertInto('project_item_repeat_runs')
    .values({ repeat_id: repeatId, occurs_on: day, workspace_id: world.workspaceId })
    .execute();
  await world.db
    .updateTable('project_item_repeats')
    .set({ next_on: next })
    .where('id', '=', repeatId)
    .execute();
};

const trailOf = async (world: World): Promise<readonly unknown[]> =>
  (
    await world.db
      .selectFrom('audit_log')
      .select(['actor_user_id', 'target_id', 'metadata'])
      .where('workspace_id', '=', world.workspaceId)
      .where('action', '=', 'project.item_repeats_changed')
      .orderBy('created_at')
      // Two of one moment, by their act.
      .orderBy((row) => row.fn<string>('jsonb_extract_path_text', ['metadata', row.val('act')]))
      .execute()
  ).map((row) => ({ who: row.actor_user_id, project: row.target_id, said: row.metadata }));

describe('integration: an item set to repeat (D-521)', () => {
  test('the item is the first one: today is made with it, the next day is the rule’s, and it says so itself', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const stage = await anItem(
        world,
        'Operasyon',
        { typeId: typeId(world.project, true) },
        'lena',
      );
      const item = await anItem(world, 'Haftalık rapor', { parentId: stage.id });
      await anItem(world, 'Sayıları topla', { parentId: item.id });
      const repeat = await aRepeat(world, { fromItemId: item.id, rule: MONDAYS });
      expect(repeat).toMatchObject({
        title: 'Haftalık rapor',
        contains: false,
        itemsUnder: 1,
        parentId: stage.id,
        parentLeft: false,
        rule: MONDAYS,
        startsOn: '2026-09-09',
        endsOn: null,
        nextOn: '2026-09-14',
        pausedAt: null,
        refusal: null,
        left: [],
        setBy: person(world, 'bob').userId,
      });
      expect(repeat.definition.items.map(({ title }) => title)).toEqual([
        'Haftalık rapor',
        'Sayıları topla',
      ]);
      expect(await daysMade(db, repeat.id)).toEqual([['2026-09-09', item.id]]);

      const read = await world.call('mel', 'GET', `/work-items/${item.id}`);
      expect(Value.Check(WorkItemRead, read.body)).toBe(true);
      expect((read.body as WorkItemRead).repeat).toEqual({
        id: repeat.id,
        projectId: world.project.id,
        occursOn: '2026-09-09',
        nextOn: '2026-09-14',
        pausedAt: null,
        rule: MONDAYS,
        setBy: person(world, 'bob').userId,
      });
      // One that does not repeat, and a guest, are told nothing.
      const other = await world.call('mel', 'GET', `/work-items/${stage.id}`);
      expect(other.body).not.toHaveProperty('repeat');
      const guests = await world.call('gul', 'GET', `/work-items/${item.id}`);
      expect(guests.status).toBe(200);
      expect(guests.body).not.toHaveProperty('repeat');

      const list = await world.call('mel', 'GET', repeatsOf(world));
      expect(Value.Check(ItemRepeats, list.body)).toBe(true);
      const { definition, madeOn: lastDay, ...summary } = repeat;
      expect(lastDay).toBe('2026-09-09');
      expect(definition.items).toHaveLength(2);
      expect(list.body).toEqual({ projectId: world.project.id, repeats: [summary] });
      const whole = await world.call('mel', 'GET', `${repeatsOf(world)}/${repeat.id}`);
      expect(whole.body).toEqual(repeat);
    });
  });

  test('today is the workspace’s day, not the server’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const setAt = async (zone: string): Promise<ItemRepeat> => {
        await db
          .updateTable('workspaces')
          .set({ time_zone: zone })
          .where('id', '=', world.workspaceId)
          .execute();
        // Ten in the evening of the 9th in Greenwich, the 10th in Istanbul already.
        return await aRepeat(world, {}, 'bob', '2026-09-09T22:00:00.000Z');
      };
      expect(await setAt('Europe/Istanbul')).toMatchObject({
        startsOn: '2026-09-10',
        nextOn: '2026-09-11',
      });
      expect(await setAt('America/New_York')).toMatchObject({
        startsOn: '2026-09-09',
        nextOn: '2026-09-10',
      });
    });
  });

  test('the days of a week are kept in their order, however they were given', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const rule = { unit: 'week', every: 1, weekdays: [5, 1] };
      const repeat = await aRepeat(world, { rule });
      expect(repeat).toMatchObject({ rule: { ...rule, weekdays: [1, 5] }, nextOn: '2026-09-11' });
      expect((await changed(world, repeat, { rule }, '2026-09-10')).updatedAt).toBe(
        repeat.updatedAt,
      );
    });
  });

  test('a rhythm that would not come again by its last day, and one the contract does not have, are refused on the field', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const refused = async (given: Record<string, unknown>): Promise<unknown> => {
        const answer = await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world), {
          id: anId(),
          fromItemId: item.id,
          rule: MONDAYS,
          ...given,
        });
        return [answer.status, fieldsOf(answer).map((field) => field.split('/')[0])];
      };
      for (const endsOn of ['2026-09-08', '2026-09-09', '2026-09-13'])
        expect({ endsOn, said: await refused({ endsOn }) }).toEqual({
          endsOn,
          said: [400, ['endsOn']],
        });
      expect((await refused({ rule: { unit: 'hour', every: 1 } })) as unknown[]).toContain(400);
      expect((await refused({ rule: { ...MONDAYS, weekdays: [] } })) as unknown[]).toContain(400);
      // The day it would come on is a last day it may have.
      expect((await aRepeat(world, { rule: MONDAYS, endsOn: '2026-09-14' })).nextOn).toBe(
        '2026-09-14',
      );
    });
  });

  test('an item of one repeat is given no second; one in the trash, of another project or with too much under it, none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const repeat = await aRepeat(world, { fromItemId: item.id });
      const set = async (fromItemId: string, project = world.project.id): Promise<Answer> =>
        await on(world)('2026-09-09', 'oz', 'POST', repeatsOf(world, project), {
          id: anId(),
          fromItemId,
          rule: DAILY,
        });
      expect(code(await set(item.id))).toEqual([409, 'ITEM_HAS_REPEAT']);
      const trashed = await anItem(world, 'Çöpte');
      await deleted(world, trashed);
      expect(code(await set(trashed.id))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
      const second = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      const free = await anItem(world, 'Boşta');
      expect(code(await set(free.id, second.id))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
      expect(code(await set(free.id, anId()))).toEqual([404, 'PROJECT_NOT_FOUND']);
      for (let at = 0; at <= ITEM_TEMPLATE_ITEMS_UNDER_MAX; at += 1)
        await anItem(world, `Alt ${String(at)}`, { parentId: free.id });
      expect(fieldsOf(await set(free.id))).toEqual(['fromItemId']);
      // Once its repeat is gone the item may be set anew, and it is the item that says so.
      expect((await world.call('bob', 'DELETE', `${repeatsOf(world)}/${repeat.id}`)).status).toBe(
        204,
      );
      expect((await world.call('bob', 'GET', `/work-items/${item.id}`)).body).not.toHaveProperty(
        'repeat',
      );
      expect((await set(item.id)).status).toBe(201);
    });
  });

  test('the same request again answers what it set; its id in another project is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      // No last day is said the same way as in a change.
      const body = { id: anId(), fromItemId: item.id, rule: DAILY, endsOn: null };
      const first = await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world), body);
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ endsOn: null, assigneeId: null });
      const again = await on(world)('2026-09-10', 'bob', 'POST', repeatsOf(world), body);
      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
      const second = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      const there = await anItem(world, 'Oradaki', { projectId: second.id });
      const elsewhere = await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world, second.id), {
        ...body,
        fromItemId: there.id,
      });
      expect([elsewhere.status, fieldsOf(elsewhere)]).toEqual([400, ['id']]);
      expect(await daysMade(db, body.id)).toHaveLength(1);
    });
  });

  test('another workspace’s repeat is not there, and a new one under its id is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const other = await aWorld(db);
      const theirs = await aRepeat(other);
      const item = await anItem(world, 'Rapor');
      const taken = await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world), {
        id: theirs.id,
        fromItemId: item.id,
        rule: DAILY,
      });
      expect([taken.status, fieldsOf(taken)]).toEqual([400, ['id']]);
      expect(await daysMade(db, theirs.id)).toHaveLength(1);
      const path = `${repeatsOf(world)}/${theirs.id}`;
      expect(code(await world.call('oz', 'GET', path))).toEqual([404, 'ITEM_REPEAT_NOT_FOUND']);
      expect(code(await world.call('oz', 'DELETE', path))).toEqual([404, 'ITEM_REPEAT_NOT_FOUND']);
      expect(code(await change(world, theirs, { paused: true }, '2026-09-09', 'oz'))).toEqual([
        404,
        'ITEM_REPEAT_NOT_FOUND',
      ]);
      for (const method of ['GET', 'DELETE'])
        expect(code(await world.call('oz', method, `${repeatsOf(world)}/degil`))).toEqual([
          404,
          'ITEM_REPEAT_NOT_FOUND',
        ]);
      expect(code(await world.call('oz', 'GET', repeatsOf(other)))).toEqual([
        404,
        'PROJECT_NOT_FOUND',
      ]);
    });
  });
});

describe('integration: who sets and changes an item that repeats (D-521)', () => {
  test('its setter, the lead, an owner and an admin change, pause and delete it; another member and a guest do not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const who of ['bob', 'lena', 'oz', 'ada']) {
        const repeat = await aRepeat(world);
        const path = `${repeatsOf(world)}/${repeat.id}`;
        expect(code(await change(world, repeat, { paused: true }, '2026-09-09', 'mel'))).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(code(await world.call('mel', 'DELETE', path))).toEqual([403, 'FORBIDDEN']);
        expect((await changed(world, repeat, { paused: true }, '2026-09-09', who)).pausedAt).toBe(
          '2026-09-09T12:00:00.000Z',
        );
        expect({ who, status: (await world.call(who, 'DELETE', path)).status }).toEqual({
          who,
          status: 204,
        });
        expect(code(await world.call(who, 'DELETE', path))).toEqual([404, 'ITEM_REPEAT_NOT_FOUND']);
      }
    });
  });

  test('a guest is refused whatever the body, and sees none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      const path = `${repeatsOf(world)}/${repeat.id}`;
      for (const [method, at, body] of [
        ['GET', repeatsOf(world)],
        ['GET', path],
        ['POST', repeatsOf(world), {}],
        ['PATCH', path, {}],
        ['DELETE', path],
      ] as const)
        expect({ method, said: code(await world.call('gul', method, at, body)) }).toEqual({
          method,
          said: [403, 'FORBIDDEN'],
        });
    });
  });

  test('an item that holds others is set, or put in the place of one, by the lead or an admin alone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const stage = await anItem(world, 'Aşama', { typeId: typeId(world.project, true) }, 'lena');
      const body = { id: anId(), fromItemId: stage.id, rule: DAILY };
      expect(code(await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world), body))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      const repeat = await aRepeat(world);
      expect(code(await change(world, repeat, { fromItemId: stage.id }))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      const held = await changed(world, repeat, { fromItemId: stage.id }, '2026-09-09', 'lena');
      expect(held).toMatchObject({ contains: true, title: 'Aşama' });
      // Who set it still changes how often it comes: that makes nothing they could not.
      expect((await changed(world, held, { rule: MONDAYS })).nextOn).toBe('2026-09-14');
      expect((await aRepeat(world, body, 'lena')).contains).toBe(true);
    });
  });

  test('an archived project’s are read and not changed, whatever the body', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      const path = `${repeatsOf(world)}/${repeat.id}`;
      const archived = await world.call('oz', 'PATCH', `/projects/${world.project.id}`, {
        archived: true,
      });
      expect(archived.status).toBe(200);
      expect((await world.call('mel', 'GET', path)).body).toEqual(repeat);
      for (const [method, at, body] of [
        ['POST', repeatsOf(world), {}],
        ['PATCH', path, {}],
        ['DELETE', path],
      ] as const)
        expect({ method, said: code(await world.call('oz', method, at, body)) }).toEqual({
          method,
          said: [409, 'PROJECT_ARCHIVED'],
        });
    });
  });

  test('the trail says what was done, by whom and to which, never its title; a save that changes nothing says nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      let repeat = await aRepeat(world);
      repeat = await changed(world, repeat, { rule: DAILY, paused: false });
      repeat = await changed(world, repeat, { rule: MONDAYS, paused: true }, '2026-09-10');
      repeat = await changed(world, repeat, { paused: false }, '2026-09-11', 'lena');
      await on(world)('2026-09-12', 'oz', 'DELETE', `${repeatsOf(world)}/${repeat.id}`);
      const by = (who: string, act: string): unknown => ({
        who: person(world, who).userId,
        project: world.project.id,
        said: { repeat: repeat.id, act },
      });
      expect(await trailOf(world)).toEqual([
        by('bob', 'made'),
        by('bob', 'changed'),
        by('bob', 'paused'),
        by('lena', 'resumed'),
        by('oz', 'deleted'),
      ]);
    });
  });
});

describe('integration: an item that repeats, changed (D-521)', () => {
  test('a change of one somebody changed since is told, and writes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const read = await aRepeat(world);
      const now = await changed(world, read, { rule: MONDAYS }, '2026-09-10');
      expect(code(await change(world, read, { paused: true }, '2026-09-10'))).toEqual([
        409,
        'ITEM_REPEAT_CHANGED',
      ]);
      expect((await world.call('bob', 'GET', `${repeatsOf(world)}/${read.id}`)).body).toEqual(now);
    });
  });

  test('nothing given, and both a definition and an item, are refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      expect(fieldsOf(await change(world, repeat, {}))).toEqual(['rule']);
      const both = { definition: repeat.definition, fromItemId: anId() };
      expect(fieldsOf(await change(world, repeat, both))).toEqual(['fromItemId']);
    });
  });

  test('another rhythm is counted from today, on a day it was not made on yet', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      // The day it was set on is made: today is not made again.
      const every3 = await changed(world, repeat, { rule: { unit: 'day', every: 3 } });
      expect(every3).toMatchObject({ startsOn: '2026-09-09', nextOn: '2026-09-12' });
      // On a day it was not made on, that day may be the first of the new one.
      const fridays = { unit: 'week', every: 2, weekdays: [5] };
      const friday = await changed(world, every3, { rule: fridays }, '2026-09-11');
      expect(friday).toMatchObject({ startsOn: '2026-09-11', nextOn: '2026-09-11' });
      await madeOn(world, repeat.id, '2026-09-11', '2026-09-25');
      const read = await world.call('mel', 'GET', `${repeatsOf(world)}/${repeat.id}`);
      expect(read.body).toMatchObject({ madeOn: '2026-09-11' });
      const again = await changed(world, friday, { rule: DAILY }, '2026-09-11');
      expect(again).toMatchObject({ startsOn: '2026-09-11', nextOn: '2026-09-12' });
    });
  });

  test('a day made in a zone left since is not made again', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      // The workspace moved west: it is the 9th again, and the 10th was made.
      await madeOn(world, repeat.id, '2026-09-10', '2026-09-11');
      expect((await changed(world, repeat, { rule: { unit: 'day', every: 2 } })).nextOn).toBe(
        '2026-09-11',
      );
    });
  });

  test('another last day keeps the day it has, a missed one too; one before it, or past, is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world, { rule: MONDAYS });
      // It is the 15th, and the 14th was missed: still to be made up for.
      const ending = await changed(world, repeat, { endsOn: '2026-09-30' }, '2026-09-15');
      expect(ending).toMatchObject({
        endsOn: '2026-09-30',
        nextOn: '2026-09-14',
        startsOn: '2026-09-09',
      });
      const past = await change(world, ending, { endsOn: '2026-09-14' }, '2026-09-15');
      expect([past.status, fieldsOf(past)]).toEqual([400, ['endsOn']]);
      const open = await changed(world, ending, { endsOn: null }, '2026-09-15');
      expect(open).toMatchObject({ endsOn: null, nextOn: '2026-09-14' });
      await madeOn(world, repeat.id, '2026-09-14', '2026-09-21');
      const before = await change(world, open, { endsOn: '2026-09-20' }, '2026-09-15');
      expect([before.status, fieldsOf(before)]).toEqual([400, ['endsOn']]);
    });
  });

  test('one that ended stays, keeps its last day through other changes, and goes on with a later one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world, { endsOn: '2026-09-10' });
      await db
        .updateTable('project_item_repeats')
        .set({ next_on: null })
        .where('id', '=', repeat.id)
        .execute();
      const { definition } = repeat;
      const renamed = await changed(
        world,
        repeat,
        {
          definition: {
            ...definition,
            items: definition.items.map((item) => ({ ...item, title: 'Yeni' })),
          },
          endsOn: '2026-09-10',
        },
        '2026-09-20',
      );
      expect(renamed).toMatchObject({ title: 'Yeni', nextOn: null, endsOn: '2026-09-10' });
      const onlyRule = await change(world, renamed, { rule: MONDAYS }, '2026-09-20');
      expect([onlyRule.status, fieldsOf(onlyRule)]).toEqual([400, ['rule']]);
      expect((await changed(world, renamed, { endsOn: '2026-09-30' }, '2026-09-20')).nextOn).toBe(
        '2026-09-20',
      );
    });
  });

  test('what falls in a pause is not made; going on, it falls first on a day from today on that was not made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      const paused = await changed(world, repeat, { paused: true }, '2026-09-09');
      expect(paused).toMatchObject({ nextOn: null, pausedAt: '2026-09-09T12:00:00.000Z' });
      expect((await changed(world, paused, { paused: true }, '2026-09-10')).updatedAt).toBe(
        paused.updatedAt,
      );
      // Today was made already: the same day, going on starts with tomorrow.
      const soon = await changed(world, paused, { paused: false }, '2026-09-09T13:00:00.000Z');
      expect(soon).toMatchObject({ pausedAt: null, nextOn: '2026-09-10', startsOn: '2026-09-09' });
      const again = await changed(world, soon, { paused: true }, '2026-09-09T14:00:00.000Z');
      expect((await changed(world, again, { paused: false }, '2026-09-20')).nextOn).toBe(
        '2026-09-20',
      );
    });
  });

  test('a rhythm changed in a pause waits for its end; one whose last day passed meanwhile has ended', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      const paused = await changed(world, repeat, { paused: true, rule: MONDAYS }, '2026-09-10');
      expect(paused).toMatchObject({ nextOn: null, rule: MONDAYS });
      const ending = await changed(world, paused, { endsOn: '2026-09-21' }, '2026-09-16');
      expect(ending).toMatchObject({ nextOn: null, endsOn: '2026-09-21' });
      // Before its next Monday there is none left.
      expect(fieldsOf(await change(world, ending, { endsOn: '2026-09-20' }, '2026-09-16'))).toEqual(
        ['endsOn'],
      );
      const over = await changed(world, ending, { paused: false }, '2026-09-22');
      expect(over).toMatchObject({ nextOn: null, pausedAt: null });
    });
  });

  test('a person’s change clears why the last try was refused; one that changes nothing keeps it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      await db
        .updateTable('project_item_repeats')
        .set({ refused_at: NOW, refusal: 'WIP_LIMIT_REACHED' })
        .where('id', '=', repeat.id)
        .execute();
      const refusal = { at: NOW.toISOString(), reason: 'WIP_LIMIT_REACHED' };
      expect((await changed(world, repeat, { rule: DAILY })).refusal).toEqual(refusal);
      expect((await changed(world, repeat, { rule: MONDAYS }, '2026-09-10')).refusal).toBeNull();
    });
  });

  test('read again from another item it is made as that one is, and under its parent; a definition keeps the parent', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const parent = await anItem(world, 'Aylık işler');
      const other = await anItem(world, 'Fatura', { parentId: parent.id });
      const repeat = await aRepeat(world);
      const from = await changed(world, repeat, { fromItemId: other.id }, '2026-09-10');
      expect(from).toMatchObject({ title: 'Fatura', parentId: parent.id, nextOn: '2026-09-10' });
      const { definition } = from;
      const given = {
        ...definition,
        items: definition.items.map((item) => ({ ...item, labelIds: [anId()] })),
      };
      const kept = await changed(world, from, { definition: given }, '2026-09-11');
      // A label the project does not have is left out, and said; nothing is changed by it.
      expect(kept).toMatchObject({ parentId: parent.id, left: [{ kind: 'label', count: 1 }] });
      expect(kept.updatedAt).toBe(from.updatedAt);
      // An item that holds others is at the top of its project, whatever it was made under.
      const stages = await changed(
        world,
        from,
        { definition: { ...definition, contains: true } },
        '2026-09-12',
        'lena',
      );
      expect(stages).toMatchObject({ contains: true, parentId: null, parentLeft: false });
      expect(
        fieldsOf(
          await change(world, stages, {
            definition: { ...definition, items: [...definition.items, ...definition.items] },
          }),
        ),
      ).toEqual(['definition']);
    });
  });
});

describe('integration: an item that repeats, as its project stands now (D-521)', () => {
  test('one that holds none is not taken by a project all of whose types hold others', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const stage = await anItem(world, 'Aşama', { typeId: typeId(world.project, true) }, 'lena');
      const repeat = await aRepeat(world, { fromItemId: stage.id }, 'lena');
      await db
        .deleteFrom('project_types')
        .where('project_id', '=', world.project.id)
        .where('contains', '=', false)
        .execute();
      const definition = { ...repeat.definition, contains: false };
      const answer = await change(world, repeat, { definition }, '2026-09-09', 'lena');
      expect([answer.status, fieldsOf(answer)]).toEqual([400, ['definition']]);
    });
  });

  test('a parent that is done, in the trash, moved or too deep makes it at the top, and is said', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const top = await anItem(world, 'Üst');
      const parent = await anItem(world, 'Aylık işler');
      const item = await anItem(world, 'Fatura', { parentId: parent.id });
      const sub = await anItem(world, 'Ek', { parentId: item.id });
      const repeat = await aRepeat(world, { fromItemId: item.id });
      await world.call('bob', 'PATCH', `/work-items/${item.id}`, { parentId: null });
      const read = async (): Promise<unknown> => {
        const list = (await world.call('mel', 'GET', repeatsOf(world))).body as ItemRepeats;
        return list.repeats.map(({ parentId, parentLeft }) => ({ parentId, parentLeft }));
      };
      const stands = [{ parentId: parent.id, parentLeft: false }];
      const gone = [{ parentId: null, parentLeft: true }];
      const patch = async (given: Record<string, unknown>): Promise<void> => {
        const answer = await world.call('bob', 'PATCH', `/work-items/${parent.id}`, given);
        expect(code(answer)).toEqual([200, undefined]);
      };
      expect(await read()).toEqual(stands);
      await patch({ status: statusId(world.project, 'done') });
      expect(await read()).toEqual(gone);
      await patch({ status: statusId(world.project, 'open') });
      expect(await read()).toEqual(stands);
      // One level lower there is no room for what is under the item.
      await patch({ parentId: top.id });
      expect(await read()).toEqual(gone);
      await patch({ parentId: null });
      const second = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      await patch({ projectId: second.id });
      expect(await read()).toEqual(gone);
      await patch({ projectId: world.project.id });
      expect(await read()).toEqual(stands);
      await deleted(world, parent);
      expect(await read()).toEqual(gone);
      expect(sub.parentId).toBe(item.id);
      expect(repeat.itemsUnder).toBe(1);
    });
  });

  test('somebody who left is not in it any more, and who set it is still named', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mel = person(world, 'mel').userId;
      const item = await anItem(world, 'Yedek', { assigneeId: mel });
      const repeat = await aRepeat(world, { fromItemId: item.id }, 'mel');
      expect(repeat.definition.items[0]?.assigneeId).toBe(mel);
      const listed = async (): Promise<unknown> =>
        ((await world.call('bob', 'GET', repeatsOf(world))).body as ItemRepeats).repeats.map(
          ({ assigneeId }) => assigneeId,
        );
      expect(await listed()).toEqual([mel]);
      const removed = await world.call('oz', 'DELETE', `/members/${mel}`);
      expect(removed.status).toBeLessThan(300);
      const read = (await world.call('bob', 'GET', `${repeatsOf(world)}/${repeat.id}`))
        .body as ItemRepeat;
      expect(read).toMatchObject({ setBy: mel, left: [{ kind: 'person', count: 1 }] });
      expect(read.definition.items[0]).not.toHaveProperty('assigneeId');
      expect(await listed()).toEqual([null]);
    });
  });

  test('an item moved to another project still says which repeat it is of, and where that is', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const repeat = await aRepeat(world, { fromItemId: item.id });
      const second = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      await world.call('bob', 'PATCH', `/work-items/${item.id}`, { projectId: second.id });
      const read = (await world.call('bob', 'GET', `/work-items/${item.id}`)).body as WorkItemRead;
      expect(read.projectId).toBe(second.id);
      expect(read.repeat).toMatchObject({ id: repeat.id, projectId: world.project.id });
      const again = await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world, second.id), {
        id: anId(),
        fromItemId: item.id,
        rule: DAILY,
      });
      expect(code(again)).toEqual([409, 'ITEM_HAS_REPEAT']);
    });
  });

  test('one a later release wrote is said to be unreadable, never gone: in no list, on no item, mended by a save or deleted', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const repeat = await aRepeat(world, { fromItemId: item.id });
      const path = `${repeatsOf(world)}/${repeat.id}`;
      const later = async (given: { rule?: string; definition?: string }): Promise<void> => {
        await db
          .updateTable('project_item_repeats')
          .set(given)
          .where('id', '=', repeat.id)
          .execute();
      };
      const unreadable = [409, 'ITEM_REPEAT_UNREADABLE'];
      await later({ rule: JSON.stringify({ unit: 'finished', after: 3 }) });
      expect(code(await world.call('bob', 'GET', path))).toEqual(unreadable);
      expect((await world.call('bob', 'GET', repeatsOf(world))).body).toMatchObject({
        repeats: [],
      });
      const read = await world.call('bob', 'GET', `/work-items/${item.id}`);
      expect(read.status).toBe(200);
      expect(read.body).not.toHaveProperty('repeat');
      expect(code(await change(world, repeat, { paused: true }))).toEqual(unreadable);
      const mended = await changed(world, repeat, { rule: MONDAYS }, '2026-09-10');
      expect(mended.nextOn).toBe('2026-09-14');
      await later({ definition: JSON.stringify({ v: 2 }) });
      expect(code(await change(world, mended, { rule: DAILY }))).toEqual(unreadable);
      expect(code(await world.call('bob', 'GET', path))).toEqual(unreadable);
      expect((await world.call('bob', 'DELETE', path)).status).toBe(204);
    });
  });
});

describe('integration: how many items repeat (D-521)', () => {
  /** Repeats as rows, in a project of the workspace. */
  const fill = async (
    world: World,
    projectId: string,
    count: number,
    repeat: ItemRepeat,
  ): Promise<void> => {
    if (count === 0) return;
    await world.db
      .insertInto('project_item_repeats')
      .values(
        Array.from({ length: count }, () => ({
          id: anId(),
          workspace_id: world.workspaceId,
          project_id: projectId,
          definition: JSON.stringify(repeat.definition),
          rule: JSON.stringify(DAILY),
          starts_on: '2026-09-09',
          next_on: '2026-09-10',
          created_by: person(world, 'bob').userId,
          parent_id: repeat.parentId,
        })),
      )
      .execute();
  };
  const oneMore = async (world: World, item: WorkItem): Promise<unknown> =>
    code(
      await on(world)('2026-09-09', 'bob', 'POST', repeatsOf(world), {
        id: anId(),
        fromItemId: item.id,
        rule: DAILY,
      }),
    );

  test('a project has the most it may and not one more, read in as many statements as one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const parent = await anItem(world, 'Üst');
      const from = await anItem(world, 'Rapor', {
        parentId: parent.id,
        assigneeId: person(world, 'mel').userId,
      });
      const repeat = await aRepeat(world, { fromItemId: from.id });
      // Once before it is counted: a session writes that it was used, now and then.
      await on(world)('2026-09-09', 'mel', 'GET', repeatsOf(world));
      const one = countStatements(db);
      await on({ ...world, db: one.db })('2026-09-09', 'mel', 'GET', repeatsOf(world));
      const ofOne = one.count();
      await fill(world, world.project.id, ITEM_REPEATS_PER_PROJECT_MAX - 2, repeat);
      const [last, over] = [await anItem(world, 'Son'), await anItem(world, 'Fazla')];
      expect(await oneMore(world, last)).toEqual([201, undefined]);
      expect(await oneMore(world, over)).toEqual([409, 'ITEM_REPEATS_LIMIT']);
      const { db: counted, count } = countStatements(db);
      const read = await on({ ...world, db: counted })(
        '2026-09-09',
        'mel',
        'GET',
        repeatsOf(world),
      );
      expect((read.body as ItemRepeats).repeats).toHaveLength(ITEM_REPEATS_PER_PROJECT_MAX);
      expect(count()).toBe(ofOne);
    });
  });

  test('a workspace has the most it may in all its projects', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const repeat = await aRepeat(world);
      const second = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      await fill(world, second.id, ITEM_REPEATS_PER_WORKSPACE_MAX - 2, repeat);
      const [last, over] = [await anItem(world, 'Son'), await anItem(world, 'Fazla')];
      expect(await oneMore(world, last)).toEqual([201, undefined]);
      expect(await oneMore(world, over)).toEqual([409, 'ITEM_REPEATS_LIMIT']);
    });
  });
});
