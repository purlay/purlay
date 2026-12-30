/**
 * Several items made in one request through HTTP (D-535), the lines of a pasted list: all of them or none, by the rules of one, once
 * however often it is sent, a refusal naming the item it is of; and what a hundred of them cost.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  WORK_ITEMS_MADE_PER_REQUEST_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEM_BATCH_BODY_MAX_BYTES,
  WORK_ITEM_TITLE_MAX,
  writeCostOfItems,
  type CreatedWorkItems,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { AUTH_BUDGET, COSTLY_READ_BUDGET } from '../../../ingress/http/rate-limit';
import { withoutRequest } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import { testDependencies } from '../../../testing/doubles';
import {
  aMakeWorld,
  anId,
  makeClock,
  makePermissions,
  realInbox,
  type MakeWorld,
} from '../../../testing/make-world';
import { countStatements } from '../../../testing/statement-counter';
import { anItem, code, deleted, person, statusId, typeId } from '../../../testing/trash-world';
import { makeWorkItems } from '../item-batch';

afterAll(async () => {
  await closeIntegrationDatabase();
});

interface Line extends Record<string, unknown> {
  readonly id: string;
  readonly title: string;
}

const linesOf = (
  world: MakeWorld,
  titles: readonly string[],
  given: Record<string, unknown> = {},
): readonly Line[] =>
  titles.map((title) => ({ id: anId(), title, projectId: world.project.id, ...given }));

const titlesUpTo = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, at) => `Satır ${String(at + 1)}`);

const ask = async (
  world: MakeWorld,
  items: readonly unknown[],
  who = 'bob',
): ReturnType<MakeWorld['call']> => await world.call(who, 'POST', '/work-items/batch', { items });

const itemsOf = (answer: { readonly body: unknown }): readonly WorkItem[] =>
  (answer.body as CreatedWorkItems).items;

const made = async (
  world: MakeWorld,
  items: readonly unknown[],
  who = 'bob',
): Promise<readonly WorkItem[]> => {
  const answer = await ask(world, items, who);
  expect(code(answer)).toEqual([201, undefined]);
  return itemsOf(answer);
};

/** The fields a refusal names. */
const fieldsOf = (answer: { readonly body: unknown }): readonly string[] =>
  Object.keys(
    (answer.body as { error: { details?: { fields?: object } } }).error.details?.fields ?? {},
  );

const count = async (
  db: Executor,
  world: MakeWorld,
  table: 'work_items' | 'inbox_entries' | 'project_events' | 'audit_log' = 'work_items',
): Promise<number> => {
  const { rows } = await sql<{ count: number }>`select count(*)::int as count
    from ${sql.table(table)} where workspace_id = ${world.workspaceId}`.execute(db);
  return rows[0]?.count ?? -1;
};

describe('integration: several items in one request (D-535)', () => {
  test('are made in the order given, each last under the one parent, with the numbers of a make of each', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const parent = await anItem(world, 'Üst');
      const there = await anItem(world, 'Duran', { parentId: parent.id });
      const titles = ['Iğdır şubesi', 'İzmir: çatı ölçüsü', '  Şube açılışı  ', '👩‍💻 kurulum'];
      const lines = linesOf(world, titles, {
        parentId: parent.id,
        statusId: statusId(world.project, 'open'),
        priority: 'high',
        labelIds: [world.labels[1]],
        dueOn: '2026-12-31',
      });
      const items = await made(world, lines);
      expect(items.map(({ id }) => id)).toEqual(lines.map(({ id }) => id));
      expect(items.map(({ title }) => title)).toEqual(titles.map((title) => title.trim()));
      expect(items.map(({ number }) => number)).toEqual(
        items.map((_, at) => (there.number ?? 0) + 1 + at),
      );
      for (const item of items)
        expect(item).toMatchObject({
          parentId: parent.id,
          depth: 2,
          state: 'open',
          priority: 'high',
          dueOn: '2026-12-31',
          createdBy: person(world, 'bob').userId,
        });
      const { rows } = await sql<{ title: string }>`select title from work_items
        where parent_id = ${parent.id} order by rank, id`.execute(db);
      expect(rows.map(({ title }) => title)).toEqual([
        'Duran',
        ...titles.map((title) => title.trim()),
      ]);
    });
  });

  test('one, a hundred, and in no project; a hundred and one, none, and two of one id are refused', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      expect(await made(world, linesOf(world, ['Tek']))).toHaveLength(1);
      const most = titlesUpTo(WORK_ITEMS_MADE_PER_REQUEST_MAX);
      expect(await made(world, linesOf(world, most))).toHaveLength(most.length);
      const loose = await made(
        world,
        ['Bir', 'İki'].map((title) => ({ id: anId(), title })),
      );
      expect(loose.map(({ projectId, number }) => [projectId, number])).toEqual([
        [null, null],
        [null, null],
      ]);
      const before = await count(db, world);
      const over = await ask(world, linesOf(world, [...most, 'Fazla']));
      expect([code(over), fieldsOf(over)]).toEqual([[400, 'VALIDATION_FAILED'], ['items']]);
      expect(code(await ask(world, []))).toEqual([400, 'VALIDATION_FAILED']);
      const [one, two] = linesOf(world, ['Bir', 'İki']);
      const twice = await ask(world, [one, { ...two, id: one?.id }]);
      expect([code(twice), fieldsOf(twice)]).toEqual([[400, 'VALIDATION_FAILED'], ['items/1/id']]);
      expect(await count(db, world)).toBe(before);
    });
  });

  test('what is one item’s own fault names it, and nothing is made', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const other = await anItem(world, 'Başka');
      const before = [await count(db, world), await count(db, world, 'audit_log')];
      const later = anId().replace(/^.{8}/u, 'ffffffff');
      for (const [wrong, field] of [
        [{ title: 'ş'.repeat(WORK_ITEM_TITLE_MAX + 1) }, 'title'],
        [{ title: 'Sütun\tiki' }, 'title'],
        [{ title: '   ' }, 'title'],
        [{ id: undefined }, 'id'],
        [{ id: crypto.randomUUID() }, 'id'],
        [{ id: later }, 'id'],
        [{ projectId: undefined }, 'projectId'],
        [{ parentId: other.id }, 'parentId'],
        [{ assigneeId: anId() }, 'assigneeId'],
        [{ startsOn: '2026-12-31', dueOn: '2026-12-01' }, 'startsOn'],
        [{ labelIds: [anId()] }, 'labelIds'],
        [{ statusId: anId() }, 'statusId'],
      ] as const) {
        const lines = linesOf(world, ['Bir', 'İki', 'Üç']);
        const answer = await ask(
          world,
          lines.map((line, at) => (at === 2 ? { ...line, ...wrong } : line)),
        );
        expect([code(answer), fieldsOf(answer)]).toEqual([
          [400, 'VALIDATION_FAILED'],
          [`items/2/${field}`],
        ]);
      }
      expect([await count(db, world), await count(db, world, 'audit_log')]).toEqual(before);
    });
  });

  test('a stage gone, or done, meanwhile, an archived project, a full one and a full column refuse them all as they refuse one', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const gone = await anItem(world, 'Silinen');
      await deleted(world, gone);
      const under = await ask(world, linesOf(world, ['Bir', 'İki'], { parentId: gone.id }));
      expect([code(under), fieldsOf(under)]).toEqual([
        [400, 'VALIDATION_FAILED'],
        ['items/0/parentId'],
      ]);
      const done = await anItem(world, 'Biten');
      await world.call('lena', 'PATCH', `/work-items/${done.id}`, { state: 'done' });
      expect(code(await ask(world, linesOf(world, ['Bir'], { parentId: done.id })))).toEqual([
        409,
        'CONTAINER_DONE',
      ]);
      const before = await count(db, world);
      const open = statusId(world.project, 'open');
      const { rows } = await sql<{ held: number }>`select count(*)::int as held from work_items
        where status_id = ${open} and deleted_at is null`.execute(db);
      const limit = (rows[0]?.held ?? 0) + 2;
      await sql`update project_statuses set wip_limit = ${limit}, wip_mode = 'hard'
        where id = ${open}`.execute(db);
      expect(code(await ask(world, linesOf(world, ['Bir', 'İki', 'Üç'])))).toEqual([
        409,
        'WIP_LIMIT_REACHED',
      ]);
      expect(await count(db, world)).toBe(before);
      await sql`update project_statuses set wip_limit = null where id = ${open}`.execute(db);
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, depth, number, rank)
        select uuidv7(), ${world.workspaceId}, 'dolgu', ${world.project.id}, ${typeId(world.project, false)},
               ${open}, 1, 100000 + n, lpad(to_hex(n), 5, '0') || 'V'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - before}::int) as n`.execute(db);
      expect(code(await ask(world, linesOf(world, ['Bir', 'İki', 'Üç'])))).toEqual([
        409,
        'PROJECT_ITEMS_LIMIT',
      ]);
      await sql`update projects set archived_at = now() where id = ${world.project.id}`.execute(db);
      expect(code(await ask(world, linesOf(world, ['Bir'])))).toEqual([409, 'PROJECT_ARCHIVED']);
    });
  });

  test('are a member’s to make: a guest is refused before the body is read, and nothing of another workspace is told', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const before = await count(db, world);
      const lines = linesOf(world, ['Bir', 'İki']);
      expect(code(await ask(world, lines, 'gul'))).toEqual([403, 'FORBIDDEN']);
      expect(code(await world.call('gul', 'POST', '/work-items/batch', 'x'))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      expect(code(await ask(world, lines, 'stranger'))).toEqual([404, 'WORKSPACE_NOT_FOUND']);
      // A project of another workspace, and one that never was, are refused in the same words.
      const elsewhere = anId();
      await sql`with w as (insert into workspaces (name, slug) values ('Öteki', ${`o-${elsewhere}`}) returning id)
        insert into projects (id, workspace_id, name, key) select ${elsewhere}::uuid, id, 'Onların', 'ONL' from w`.execute(
        db,
      );
      const answers = await Promise.all(
        [elsewhere, anId()].map(async (projectId) => {
          const { status, body } = await ask(world, linesOf(world, ['Bir'], { projectId }));
          return JSON.stringify([status, body]);
        }),
      );
      expect(new Set(answers).size).toBe(1);
      // An item that holds others is its project's lead's to make, among others too.
      const stages = linesOf(world, ['Aşama', 'Aşama 2'], { typeId: typeId(world.project, true) });
      expect(code(await ask(world, stages))).toEqual([403, 'FORBIDDEN']);
      expect(await count(db, world)).toBe(before);
      expect(await made(world, stages, 'lena')).toHaveLength(2);
    });
  });

  test('asked for again are the ones made, as they are now and without what was deleted; nothing is done twice', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const lines = linesOf(world, ['Bir', 'İki', 'Üç'], {
        assigneeId: person(world, 'mel').userId,
      });
      const items = await made(world, lines);
      const left = async (): Promise<readonly number[]> => [
        await count(db, world),
        await count(db, world, 'audit_log'),
        await count(db, world, 'inbox_entries'),
        await count(db, world, 'project_events'),
      ];
      const before = await left();
      const again = await ask(world, lines);
      expect([again.status, itemsOf(again)]).toEqual([200, items]);
      expect(await left()).toEqual(before);
      // The first of them deleted, another given other words, and the project archived: it is still the same request.
      const [first, second] = items;
      if (first === undefined || second === undefined) throw new Error('three were made');
      expect((await world.call('bob', 'DELETE', `/work-items/${first.id}`)).status).toBe(200);
      await world.call('bob', 'PATCH', `/work-items/${second.id}`, { title: 'İki, düzeltildi' });
      await sql`update projects set archived_at = now() where id = ${world.project.id}`.execute(db);
      const later = await ask(world, lines);
      expect([later.status, itemsOf(later).map(({ title }) => title)]).toEqual([
        200,
        ['İki, düzeltildi', 'Üç'],
      ]);
    });
  });

  test('an id of anything else is refused', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const lines = linesOf(world, ['Bir', 'İki']);
      await made(world, lines);
      const hand = await anItem(world, 'Elle', {}, 'bob');
      const trashed = await anItem(world, 'Atılan', {}, 'bob');
      await deleted(world, trashed);
      const [fresh] = linesOf(world, ['Yeni']);
      for (const [who, items] of [
        // Another person's.
        ['mel', lines],
        // One made by hand, one in the trash, and a new item beside those of an earlier request.
        ['bob', [fresh, { ...fresh, id: hand.id }]],
        ['bob', [{ ...fresh, id: trashed.id }, fresh]],
        ['bob', [...lines, fresh]],
        // Those of the request, but its first left out: another request.
        ['bob', lines.slice(1)],
      ] as const)
        expect(code(await ask(world, items, who))).toEqual([409, 'WORK_ITEM_ID_REUSED']);
    });
  });

  test('somebody given a hundred of them is told once, and the project’s log has one line of it', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const titles = titlesUpTo(WORK_ITEMS_MADE_PER_REQUEST_MAX);
      const before = await count(db, world, 'project_events');
      await made(world, linesOf(world, titles, { assigneeId: mel }));
      const { rows } = await sql<{ params: { title: string; others: number } }>`select params
        from inbox_entries where user_id = ${mel}`.execute(db);
      expect(rows.map(({ params }) => [params.title, params.others])).toEqual([
        ['Satır 1', titles.length - 1],
      ]);
      expect((await count(db, world, 'project_events')) - before).toBeLessThanOrEqual(1);
    });
  });

  test('is charged by how many it makes', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const cost = writeCostOfItems(WORK_ITEMS_MADE_PER_REQUEST_MAX);
      expect(cost).toBe(4);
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
      const status = async (lines: number): Promise<number> =>
        (
          await limited.handle(
            new Request(`https://purlay.test${world.base}/work-items/batch`, {
              method: 'POST',
              headers: { cookie: person(world, 'bob').cookie, 'content-type': 'application/json' },
              body: JSON.stringify({ items: linesOf(world, titlesUpTo(lines)) }),
            }),
          )
        ).status;
      expect(await status(WORK_ITEMS_MADE_PER_REQUEST_MAX)).toBe(201);
      expect(await status(1)).toBe(201);
      expect(await status(1)).toBe(429);
    });
  });

  test('the longest titles of the most items, with every setting an add line gives, fit the body', () => {
    const line = {
      id: anId(),
      title: '😀'.repeat(WORK_ITEM_TITLE_MAX),
      projectId: anId(),
      typeId: anId(),
      statusId: anId(),
      parentId: anId(),
      assigneeId: anId(),
      priority: 'urgent',
      dueOn: '2026-12-31',
      labelIds: [anId()],
      fieldValues: { [anId()]: anId() },
    };
    const items = Array.from({ length: WORK_ITEMS_MADE_PER_REQUEST_MAX }, () => line);
    expect(new TextEncoder().encode(JSON.stringify({ items })).length).toBeLessThan(
      WORK_ITEM_BATCH_BODY_MAX_BYTES,
    );
  });

  test('its statements do not grow with what it makes', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const costs: number[] = [];
      for (const lines of [2, WORK_ITEMS_MADE_PER_REQUEST_MAX]) {
        const { db: counted, count: statements } = countStatements(db);
        await withoutRequest(async () => {
          await atomicallyOn(counted)(async (transaction) => {
            const { userId } = person(world, 'bob');
            const context = await memberAtWork(transaction, userId, world.workspaceId);
            const before = statements();
            const items = titlesUpTo(lines).map((title) => ({
              id: anId(),
              title,
              projectId: world.project.id,
              assigneeId: person(world, 'mel').userId,
            }));
            await makeWorkItems(
              transaction,
              makeClock,
              context,
              makePermissions,
              { items },
              realInbox,
            );
            costs.push(statements() - before);
          });
        });
      }
      console.log(`a batch of items: ${JSON.stringify(costs)} statements`);
      expect(costs[1]).toBe(costs[0]);
    });
  });
});
