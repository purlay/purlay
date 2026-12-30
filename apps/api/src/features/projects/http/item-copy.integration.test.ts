/**
 * An item copied through HTTP (D-526): what the copy keeps and what it leaves, where it goes, who may make one, and the same request
 * sent again.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  RANK_LENGTH_MAX,
  addDays,
  dayInZone,
  writeCostOfItems,
  type MadeFromItemTemplate,
  type ProjectDetail,
  type WorkItem,
  type WorkItemRead,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { AUTH_BUDGET, COSTLY_READ_BUDGET } from '../../../ingress/http/rate-limit';
import { NOW, testDependencies } from '../../../testing/doubles';
import { withoutRequest } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import {
  aMakeWorld,
  anId,
  makeClock,
  makePermissions,
  realInbox,
  type MakeWorld,
} from '../../../testing/make-world';
import { countStatements } from '../../../testing/statement-counter';
import { copyWorkItem } from '../item-copy';
import { anItem, code, deleted, person, statusId, typeId } from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const TODAY = dayInZone('UTC', NOW);

const copy = async (
  world: MakeWorld,
  itemId: string,
  given: Record<string, unknown> = {},
  who = 'bob',
): ReturnType<MakeWorld['call']> =>
  await world.call(who, 'POST', `/work-items/${itemId}/duplicate`, {
    id: anId(),
    subItems: false,
    ...given,
  });

const copied = async (
  world: MakeWorld,
  itemId: string,
  given: Record<string, unknown> = {},
  who = 'bob',
): Promise<MadeFromItemTemplate & { readonly first: WorkItem }> => {
  const answer = await copy(world, itemId, given, who);
  expect(code(answer)).toEqual([201, undefined]);
  const made = answer.body as MadeFromItemTemplate;
  const [first] = made.items;
  if (first === undefined) throw new Error('a copy is at least one item');
  return { ...made, first };
};

const read = async (world: MakeWorld, itemId: string): Promise<WorkItemRead> => {
  const answer = await world.call('bob', 'GET', `/work-items/${itemId}`);
  expect(answer.status).toBe(200);
  return answer.body as WorkItemRead;
};

const changed = async (
  world: MakeWorld,
  itemId: string,
  set: Record<string, unknown>,
): Promise<void> => {
  const answer = await world.call('lena', 'PATCH', `/work-items/${itemId}`, set);
  expect([answer.status, answer.status === 200 ? '' : answer.body]).toEqual([200, '']);
};

const count = async (db: Executor, world: MakeWorld): Promise<number> => {
  const { rows } = await sql<{ count: number }>`select count(*)::int as count from work_items
    where workspace_id = ${world.workspaceId}`.execute(db);
  return rows[0]?.count ?? -1;
};

/** The titles under a parent (`null`: the top of the project) in the project's order. */
const order = async (
  db: Executor,
  world: MakeWorld,
  parentId: string | null,
): Promise<readonly string[]> => {
  const { rows } = await sql<{ title: string }>`select title from work_items
    where project_id = ${world.project.id} and parent_id is not distinct from ${parentId}::uuid
      and deleted_at is null order by rank, id`.execute(db);
  return rows.map(({ title }) => title);
};

const aDateField = async (world: MakeWorld): Promise<string> => {
  const id = anId();
  const made = await world.call('oz', 'POST', `/projects/${world.project.id}/fields`, {
    id,
    name: 'Gözden geçirme',
    kind: 'date',
  });
  expect(made.status).toBe(201);
  return id;
};

describe('integration: a copy of an item', () => {
  test('keeps the words, the settings, the labels, the values and the person; its history, comments and followers are its own', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const day = await aDateField(world);
      const source = await anItem(world, 'Raf ölçüsü, İkinci kat', {
        body: '- [x] Ölç',
        bodyFormat: 'markdown',
        priority: 'high',
        assigneeId: mel,
        startsOn: TODAY,
        dueOn: addDays(TODAY, 9),
      });
      await changed(world, source.id, {
        estimateMinutes: 90,
        labelIds: [...world.labels],
        // A day of a field says something of the work, not when it is due: kept though it is past.
        fieldValues: { [world.fields.text]: 'ığüşöç', [day]: addDays(TODAY, -40) },
      });
      await world.call('mel', 'POST', `/work-items/${source.id}/comments`, { body: 'Bitti mi?' });
      const { items, left, first } = await copied(world, source.id);
      expect(left).toEqual([]);
      expect(items).toHaveLength(1);
      const [made, original] = [await read(world, first.id), await read(world, source.id)];
      expect(made).toMatchObject({
        title: 'Raf ölçüsü, İkinci kat',
        body: '- [x] Ölç',
        bodyFormat: 'markdown',
        priority: 'high',
        assigneeId: mel,
        startsOn: TODAY,
        dueOn: addDays(TODAY, 9),
        estimateMinutes: 90,
        remainingMinutes: null,
        projectId: world.project.id,
        typeId: original.typeId,
        statusId: original.statusId,
        createdBy: person(world, 'bob').userId,
        commentCount: 0,
      });
      expect(made.number).not.toBe(original.number);
      expect(made.labelIds).toEqual(original.labelIds);
      expect(made.fieldValues).toEqual(original.fieldValues);
      expect(original.commentCount).toBe(1);
    });
  });

  test('goes right after the item, under the same parent', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const parent = await anItem(world, 'Üst');
      const one = await anItem(world, 'Bir', { parentId: parent.id });
      await anItem(world, 'İki', { parentId: parent.id });
      const { first } = await copied(world, one.id);
      expect(first).toMatchObject({ parentId: parent.id, depth: 2 });
      expect(await order(db, world, parent.id)).toEqual(['Bir', 'Bir', 'İki']);
      await anItem(world, 'Son');
      await copied(world, parent.id);
      expect((await order(db, world, null)).slice(-3)).toEqual(['Üst', 'Üst', 'Son']);
    });
  });

  test('finds room between two items whose keys leave none', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const parent = await anItem(world, 'Üst');
      const one = await anItem(world, 'Bir', { parentId: parent.id });
      const two = await anItem(world, 'İki', { parentId: parent.id });
      const long = 'a'.repeat(RANK_LENGTH_MAX - 1);
      await sql`update work_items set rank = ${`${long}V`} where id = ${one.id}`.execute(db);
      await sql`update work_items set rank = ${`${long}W`} where id = ${two.id}`.execute(db);
      await copied(world, one.id);
      expect(await order(db, world, parent.id)).toEqual(['Bir', 'Bir', 'İki']);
    });
  });

  test('takes what is under it only when asked, on every level and in its order', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const root = await anItem(world, 'Kök');
      const a = await anItem(world, 'A', { parentId: root.id, dueOn: addDays(TODAY, 2) });
      await anItem(world, 'B', { parentId: root.id });
      await anItem(world, 'A1', { parentId: a.id });
      const gone = await anItem(world, 'Silinen', { parentId: root.id });
      await deleted(world, gone);
      expect((await copied(world, root.id)).items.map(({ title }) => title)).toEqual(['Kök']);
      const { items, first } = await copied(world, root.id, { subItems: true });
      expect(items.map(({ title }) => title)).toEqual(['Kök', 'A', 'B', 'A1']);
      expect(items.map(({ parentId }) => parentId)).toEqual([
        null,
        first.id,
        first.id,
        items[1]?.id ?? '',
      ]);
      expect(items[1]?.dueOn).toBe(addDays(TODAY, 2));
      expect(await order(db, world, first.id)).toEqual(['A', 'B']);
    });
  });

  test('is open though the item is done, and leaves the dates that are past, in the workspace’s own day', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const done = await anItem(world, 'Biten', { dueOn: TODAY });
      await changed(world, done.id, { status: statusId(world.project, 'done') });
      const { first, left } = await copied(world, done.id);
      expect(first).toMatchObject({
        state: 'open',
        statusId: statusId(world.project, 'open'),
        completedAt: null,
        dueOn: TODAY,
      });
      expect(left).toEqual([]);
      const dates = async (given: Record<string, unknown>): Promise<unknown> => {
        const source = await anItem(world, 'Tarihli', given);
        const { first: made } = await copied(world, source.id);
        return [made.startsOn, made.dueOn];
      };
      const yesterday = addDays(TODAY, -1);
      const tomorrow = addDays(TODAY, 1);
      // Begun and not due yet is a plan that still holds; one whose end is past is none.
      expect(await dates({ startsOn: yesterday, dueOn: tomorrow })).toEqual([yesterday, tomorrow]);
      expect(await dates({ startsOn: yesterday, dueOn: yesterday })).toEqual([null, null]);
      expect(await dates({ startsOn: yesterday })).toEqual([null, null]);
      expect(await dates({ startsOn: tomorrow })).toEqual([tomorrow, null]);
      // Where it is already tomorrow, today's date is past.
      const [east] = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'].filter(
        (zone) => dayInZone(zone, NOW) !== TODAY,
      );
      if (east === undefined) throw new Error('one of the two is always on another day');
      await sql`update workspaces set time_zone = ${east} where id = ${world.workspaceId}`.execute(
        db,
      );
      const there = dayInZone(east, NOW);
      expect(await dates({ dueOn: there })).toEqual([null, there]);
      expect(await dates({ dueOn: addDays(there, -1) })).toEqual([null, null]);
    });
  });

  test('leaves out somebody who left the workspace, and says so', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const source = await anItem(world, 'Melin işi', { assigneeId: mel });
      const loose = await world.call('bob', 'POST', '/work-items', {
        title: 'Projesiz',
        assigneeId: mel,
        priority: 'low',
      });
      await sql`update workspace_members set access_kind = 'guest', guest_since = now(), guest_modules = '{chat}'
        where workspace_id = ${world.workspaceId} and user_id = ${mel}`.execute(db);
      for (const id of [source.id, (loose.body as WorkItem).id]) {
        const { first, left } = await copied(world, id);
        expect(first.assigneeId).toBeNull();
        expect(left).toEqual([{ kind: 'person', count: 1 }]);
      }
    });
  });

  test('of an item in no project is in none', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const bob = person(world, 'bob').userId;
      const loose = await world.call('bob', 'POST', '/work-items', {
        title: 'Projesiz',
        assigneeId: bob,
        priority: 'low',
        dueOn: addDays(TODAY, 1),
      });
      const { first } = await copied(world, (loose.body as WorkItem).id, { subItems: true }, 'mel');
      expect(first).toMatchObject({
        title: 'Projesiz',
        projectId: null,
        number: null,
        rank: null,
        assigneeId: bob,
        priority: 'low',
        dueOn: addDays(TODAY, 1),
        createdBy: person(world, 'mel').userId,
      });
    });
  });

  test('is a member’s to make, and of one that holds others its project’s lead’s; nobody else’s', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const plain = await anItem(world, 'Düz');
      const epic = await anItem(world, 'Büyük', { typeId: typeId(world.project, true) }, 'lena');
      // Bob leads a project of his own, which gives him nothing here.
      const his = await world.call('oz', 'POST', '/projects', {
        templateId: 'blank',
        name: 'Öteki proje',
        key: 'OTE',
        leadId: person(world, 'bob').userId,
      });
      expect(code(his)).toEqual([201, undefined]);
      const elsewhere = await world.call('bob', 'POST', '/work-items', {
        title: 'Orada',
        projectId: (his.body as ProjectDetail).id,
      });
      const before = await count(db, world);
      expect(code(await copy(world, epic.id))).toEqual([403, 'FORBIDDEN']);
      expect(code(await copy(world, plain.id, {}, 'gul'))).toEqual([403, 'FORBIDDEN']);
      expect(code(await copy(world, plain.id, { id: 'x' }, 'gul'))).toEqual([403, 'FORBIDDEN']);
      expect(code(await copy(world, plain.id, {}, 'stranger'))).toEqual([
        404,
        'WORKSPACE_NOT_FOUND',
      ]);
      expect(await count(db, world)).toBe(before);
      // A member who is in no way of a project copies in it as they make in it.
      expect(
        (await copied(world, (elsewhere.body as WorkItem).id, {}, 'mel')).first.projectId,
      ).toBe((his.body as ProjectDetail).id);
      expect((await copied(world, plain.id, {}, 'mel')).items).toHaveLength(1);
      expect((await copied(world, epic.id, {}, 'lena')).items).toHaveLength(1);
      expect((await copied(world, epic.id, {}, 'ada')).items).toHaveLength(1);
    });
  });

  test('is refused where the item is not there, is of another workspace, or its project is archived', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const trashed = await anItem(world, 'Atılan');
      await deleted(world, trashed);
      const elsewhere = anId();
      await sql`with w as (insert into workspaces (name, slug) values ('Öteki', ${`o-${elsewhere}`}) returning id)
        insert into work_items (id, workspace_id, title) select ${elsewhere}::uuid, id, 'Onların' from w`.execute(
        db,
      );
      const answers = await Promise.all(
        [trashed.id, elsewhere, anId(), 'x'].map(async (id) => {
          const { status, body } = await copy(world, id);
          return JSON.stringify([status, body]);
        }),
      );
      expect(answers[0]).toContain('WORK_ITEM_NOT_FOUND');
      expect(new Set(answers).size).toBe(1);
      const kept = await anItem(world, 'Duran');
      for (const wrong of [{ id: 'x' }, { subItems: 'yes' }, { subItems: undefined }, { more: 1 }])
        expect(code(await copy(world, kept.id, wrong))).toEqual([400, 'VALIDATION_FAILED']);
      const id = anId();
      const { items } = await copied(world, kept.id, { id });
      await sql`update projects set archived_at = now() where id = ${world.project.id}`.execute(db);
      expect(code(await copy(world, kept.id))).toEqual([409, 'PROJECT_ARCHIVED']);
      // What was made before it was archived was made: the answer that was lost is had after all.
      const again = await copy(world, kept.id, { id });
      expect([again.status, (again.body as MadeFromItemTemplate).items]).toEqual([200, items]);
    });
  });

  test('asked for again is the one made, though the item is gone since; an id of anything else is refused', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const source = await anItem(world, 'Kaynak');
      await anItem(world, 'Altında', { parentId: source.id });
      const id = anId();
      const { items } = await copied(world, source.id, { id, subItems: true });
      const before = await count(db, world);
      const again = await copy(world, source.id, { id, subItems: true });
      expect([again.status, again.body]).toEqual([200, { items, left: [] }]);
      const other = await anItem(world, 'Başka');
      const hand = await anItem(world, 'Elle', {}, 'bob');
      for (const answer of [
        await copy(world, source.id, { id }, 'mel'),
        await copy(world, other.id, { id }),
        await copy(world, source.id, { id: hand.id }),
        await copy(world, source.id, { id: source.id }),
      ])
        expect(code(answer)).toEqual([409, 'WORK_ITEM_ID_REUSED']);
      await deleted(world, source);
      expect((await copy(world, source.id, { id, subItems: true })).status).toBe(200);
      expect(await count(db, world)).toBe(before + 2);
    });
  });

  test('takes fifty under it and not one more, and is charged by how many it makes', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const root = await anItem(world, 'Kök');
      const fill = async (from: number, to: number): Promise<void> => {
        await sql`
          insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id, parent_depth, depth, number, rank)
          select uuidv7(), ${world.workspaceId}, 'dolgu', ${world.project.id}, ${typeId(world.project, false)},
                 ${statusId(world.project, 'open')}, ${root.id}, 1, 2, 1000 + n, lpad(to_hex(n), 4, '0') || 'V'
          from generate_series(${from}::int, ${to}::int) as n`.execute(db);
      };
      await fill(1, ITEM_TEMPLATE_ITEMS_UNDER_MAX);
      const cost = writeCostOfItems(ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1);
      expect(cost).toBeGreaterThan(1);
      const limited = createApp(
        testDependencies({
          database: db,
          clock: makeClock,
          composition,
          rateBudgets: {
            auth: AUTH_BUDGET,
            writes: { perSecond: 0.001, burst: cost + 1 },
            costlyReads: COSTLY_READ_BUDGET,
          },
        }),
      );
      const ask = async (subItems: boolean): Promise<number> =>
        (
          await limited.handle(
            new Request(`https://purlay.test${world.base}/work-items/${root.id}/duplicate`, {
              method: 'POST',
              headers: { cookie: person(world, 'bob').cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ id: anId(), subItems }),
            }),
          )
        ).status;
      expect(await ask(true)).toBe(201);
      expect(await ask(false)).toBe(201);
      expect(await ask(false)).toBe(429);
      await fill(ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1, ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1);
      const before = await count(db, world);
      const refused = await copy(world, root.id, { subItems: true });
      expect(code(refused)).toEqual([400, 'VALIDATION_FAILED']);
      expect(await count(db, world)).toBe(before);
      expect((await copied(world, root.id)).items).toHaveLength(1);
    });
  });

  test('its statements do not grow with what it copies', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const under = async (items: number): Promise<string> => {
        const root = await anItem(world, 'Kök');
        const child = await anItem(world, 'Alt', { parentId: root.id });
        for (let at = 0; at < items; at += 1) await anItem(world, 'Yaprak', { parentId: child.id });
        return root.id;
      };
      const costs: number[] = [];
      for (const itemId of [await under(1), await under(8)]) {
        const { db: counted, count: statements } = countStatements(db);
        await withoutRequest(async () => {
          await atomicallyOn(counted)(async (transaction) => {
            const { userId } = person(world, 'bob');
            const context = await memberAtWork(transaction, userId, world.workspaceId);
            const before = statements();
            await copyWorkItem(
              transaction,
              makeClock,
              context,
              makePermissions,
              itemId,
              { id: anId(), subItems: true },
              realInbox,
            );
            costs.push(statements() - before);
          });
        });
      }
      console.log(`a copy of an item: ${JSON.stringify(costs)} statements`);
      expect(costs[1]).toBe(costs[0]);
    });
  });
});
