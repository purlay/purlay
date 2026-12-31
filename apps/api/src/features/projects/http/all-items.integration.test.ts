/**
 * The items of every project in one list (D-550, #2386) through HTTP: what a filter keeps, held to the browser's own rule over the
 * same items; what no filter shows; who is answered; and the pages, while rows change under them.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import {
  ALL_ITEMS_FILTER_MAX,
  DATE_RANGES,
  WorkItemPage,
  addDays,
  filterMatcher,
  messageId,
  type ProjectDetail,
  type SnapshotItem,
  type WorkItemPriority,
  type WorkspaceFilter,
} from '@purlay/types';
import { memberAtWork } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { countStatements } from '../../../testing/statement-counter';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  nextClock,
  person,
  restored,
  statusId,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { aUniqueSlug } from '../../../testing/users';
import { allItemsPage } from '../all-items';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const TODAY = NOW.toISOString().slice(0, 10);

interface Asked {
  readonly filter?: WorkspaceFilter;
  readonly only?: 'mine' | 'overdue';
  readonly sort?: 'due' | 'created';
  readonly after?: string | null;
  readonly limit?: number;
}

const ask = async (
  world: World,
  who: string,
  { filter, after, ...rest }: Asked,
): Promise<Answer> => {
  const query = new URLSearchParams({
    ...(filter === undefined ? {} : { filter: JSON.stringify(filter) }),
    ...(after == null ? {} : { after }),
    ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, String(value)])),
  });
  return await world.call(who, 'GET', `/all-items?${query.toString()}`);
};

const pageOf = async (world: World, asked: Asked = {}, who = 'bob'): Promise<WorkItemPage> => {
  const answer = await ask(world, who, asked);
  expect(code(answer)).toEqual([200, undefined]);
  expect(Value.Check(WorkItemPage, answer.body)).toBe(true);
  return answer.body as WorkItemPage;
};

const titles = async (world: World, asked: Asked = {}, who = 'bob'): Promise<readonly string[]> =>
  (await pageOf(world, asked, who)).data.map((item) => item.title);

/** Every page of a request, one after the other, `between` run after each. */
const everyPage = async (
  world: World,
  asked: Asked,
  between: () => Promise<void> = () => Promise.resolve(),
): Promise<readonly string[]> => {
  const seen: string[] = [];
  let after: string | null = null;
  do {
    const page: WorkItemPage = await pageOf(world, { ...asked, after });
    seen.push(...page.data.map((item) => item.id));
    after = page.nextCursor;
    // A cursor that does not move on would be followed for ever.
    if (seen.length > 200) throw new Error('the pages do not end');
    await between();
  } while (after !== null);
  return seen;
};

/** Numbers that look drawn at random and are the same in every run. */
const drawer = (seed: number): (<Value>(from: readonly Value[]) => Value) => {
  let state = seed;
  return <Value>(from: readonly Value[]): Value => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    const drawn = from[(state >>> 16) % from.length];
    if (drawn === undefined) throw new Error('nothing to draw from');
    return drawn;
  };
};

const PRIORITIES: readonly WorkItemPriority[] = ['none', 'low', 'high', 'urgent'];

/** Items of no project, every fact of a filter drawn for each: the days at the edges of the ranges read on today. */
const someItems = (people: readonly (string | null)[], count: number): readonly SnapshotItem[] => {
  const draw = drawer(7);
  const days = [null, ...[-32, -8, -1, 0, 1, 6, 7, 13, 14, 31].map((far) => addDays(TODAY, far))];
  return Array.from({ length: count }, (_, at) => {
    // An item starts no later than it is due.
    const [one, two] = [draw(days), draw(days)];
    const inOrder = one === null || two === null || one <= two;
    return {
      id: messageId(new Date(NOW.getTime() + at)),
      rank: 'V',
      number: at,
      priority: draw(PRIORITIES),
      commentCount: 0,
      parentId: null,
      depth: 1,
      typeId: null,
      title: `İş ${String(at)}`,
      state: draw(['open', 'open', 'done'] as const),
      statusId: null,
      assigneeId: draw(people),
      startsOn: inOrder ? one : two,
      dueOn: inOrder ? two : one,
      estimateMinutes: draw([null, 0, 30, 60, 480]),
      remainingMinutes: null,
      completedAt: null,
      updatedAt: NOW.toISOString(),
      updatedBy: null,
      createdBy: draw(people),
    };
  }) as unknown as readonly SnapshotItem[];
};

const keep = async (world: World, items: readonly SnapshotItem[]): Promise<void> => {
  await world.db
    .insertInto('work_items')
    .values(
      items.map((item) => ({
        id: item.id,
        workspace_id: world.workspaceId,
        title: item.title,
        state: item.state,
        completed_at: item.state === 'done' ? NOW : null,
        priority: item.priority,
        assignee_id: item.assigneeId,
        created_by: item.createdBy,
        // Text, as the API writes a day: no zone of the process moves it.
        starts_on: item.startsOn as unknown as Date | null,
        due_on: item.dueOn as unknown as Date | null,
        estimate_minutes: item.estimateMinutes,
      })),
    )
    .execute();
};

/** Clauses drawn: each there or not, a set of an "or" never without one. */
const someClauses = (
  draw: <Value>(from: readonly Value[]) => Value,
  people: readonly (string | null)[],
): WorkspaceFilter => {
  const day = (): NonNullable<WorkspaceFilter['due']> =>
    draw([
      { kind: 'none' },
      { kind: 'before', day: addDays(TODAY, draw([-1, 0, 7])) },
      { kind: 'between', from: addDays(TODAY, -8), to: addDays(TODAY, draw([-8, 0, 13])) },
      ...DATE_RANGES.map((range) => ({ kind: 'range' as const, range })),
    ]);
  const some = <Value>(from: readonly Value[]): Value[] => [...new Set([draw(from), draw(from)])];
  const [one, two] = [draw([0, 1, 2, 3, 4, 5]), draw([0, 1, 2, 3, 4, 5])];
  const asked = (at: number): boolean => at === one || at === two;
  return {
    ...(asked(0) ? { assignees: some(people) } : {}),
    ...(asked(1) ? { makers: some(people) } : {}),
    ...(asked(2) ? { priorities: some(PRIORITIES) } : {}),
    ...(asked(3) ? { due: day() } : {}),
    ...(asked(4) ? { start: day() } : {}),
    ...(asked(5)
      ? {
          estimate: draw([
            { none: true as const },
            { atLeast: 30 },
            { atMost: 60 },
            { atLeast: 0, atMost: 30 },
          ]),
        }
      : {}),
  };
};

describe('integration: what a filter over every project keeps (D-550)', () => {
  test('two hundred filters, “or” sets and ranges among them, keep in SQL the items the browser’s rule keeps', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const people = [person(world, 'bob').userId, person(world, 'mel').userId, null];
      const items = someItems(people, 90);
      await keep(world, items);
      const draw = drawer(11);
      let narrowed = 0;
      for (let at = 0; at < 200; at += 1) {
        const sets = Array.from({ length: draw([0, 2, 3, 5]) }, () => someClauses(draw, people));
        const filter: WorkspaceFilter = {
          ...(draw([true, false]) ? someClauses(draw, people) : {}),
          ...(draw([true, false]) ? { hideFinished: true } : {}),
          ...(sets.length === 0 ? {} : { any: sets }),
        };
        const byTheBrowser = items
          .filter(filterMatcher(filter, { today: TODAY }))
          .map((item) => item.id)
          .toSorted()
          .toReversed();
        const byTheServer = (await pageOf(world, { filter, sort: 'created', limit: 100 })).data.map(
          (item) => item.id,
        );
        expect({ filter, kept: byTheServer }).toEqual({ filter, kept: byTheBrowser });
        if (byTheBrowser.length > 0 && byTheBrowser.length < items.length) narrowed += 1;
      }
      // Filters that keep everything or nothing would prove little.
      expect(narrowed).toBeGreaterThan(120);
    });
  }, 60_000);

  test('the projects named, `null` for none, in the filter and in an “or” set', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const second = await world.call('oz', 'POST', '/projects', {
        templateId: 'simple-list',
        name: 'Öteki',
      });
      const other = (second.body as ProjectDetail).id;
      await anItem(world, 'Birincide');
      await anItem(world, 'Ötekinde', { projectId: other });
      await anItem(world, 'Ötekinde acil', { projectId: other, priority: 'urgent' });
      await anItem(world, 'Projesiz', { projectId: undefined });
      const kept = async (filter: WorkspaceFilter): Promise<readonly string[]> =>
        await titles(world, { filter, sort: 'created' });
      expect(await kept({ projects: [other] })).toEqual(['Ötekinde acil', 'Ötekinde']);
      expect(await kept({ projects: [null, world.project.id] })).toEqual(['Projesiz', 'Birincide']);
      expect(
        await kept({ any: [{ projects: [null] }, { projects: [other], priorities: ['urgent'] }] }),
      ).toEqual(['Projesiz', 'Ötekinde acil']);
      // A project that is not there names nothing.
      expect(await kept({ projects: [crypto.randomUUID()] })).toEqual([]);
    });
  });

  test('mine is the caller’s own; overdue is open and past due, on the workspace’s day', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = { assigneeId: person(world, 'bob').userId };
      await anItem(world, 'Benim, gecikti', { ...mine, dueOn: addDays(TODAY, -1) });
      await anItem(world, 'Benim, bugün', { ...mine, dueOn: TODAY });
      await anItem(world, 'Bitti', {
        dueOn: addDays(TODAY, -1),
        statusId: statusId(world.project, 'done'),
      });
      expect(await titles(world, { only: 'mine' })).toEqual(['Benim, gecikti', 'Benim, bugün']);
      expect(await titles(world, { only: 'mine' }, 'mel')).toEqual([]);
      expect(await titles(world, { only: 'overdue' }, 'mel')).toEqual(['Benim, gecikti']);
      // Where it is tomorrow already, what is due today is late.
      await db
        .updateTable('workspaces')
        .set({ time_zone: 'Pacific/Kiritimati' })
        .where('id', '=', world.workspaceId)
        .execute();
      expect(await titles(world, { only: 'overdue' }, 'mel')).toEqual([
        'Benim, gecikti',
        'Benim, bugün',
      ]);
      const filter: WorkspaceFilter = { due: { kind: 'range', range: 'today' } };
      expect(await titles(world, { filter })).toEqual([]);
    });
  });
});

describe('integration: what no filter over every project shows (D-550)', () => {
  test('a container, an item in the trash and an archived project’s; a project the filter names is read though archived', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await aBranch(world);
      const thrown = await anItem(world, 'Atılan', { projectId: undefined });
      await anItem(world, 'Kalan', { projectId: undefined });
      const all = async (filter: WorkspaceFilter = {}): Promise<readonly string[]> =>
        await titles(world, { filter, sort: 'created' });
      expect(await all()).toEqual(['Kalan', 'Atılan', 'Alt görev', 'Görev']);
      const deletion = await deleted(world, thrown);
      expect(await all()).toEqual(['Kalan', 'Alt görev', 'Görev']);
      await restored(world, deletion);
      const archived = await world.call('oz', 'PATCH', `/projects/${world.project.id}`, {
        archived: true,
      });
      expect(code(archived)).toEqual([200, undefined]);
      expect(await all()).toEqual(['Kalan', 'Atılan']);
      expect(await all({ any: [{ projects: [null] }, { priorities: ['none'] }] })).toEqual([
        'Kalan',
        'Atılan',
      ]);
      expect(await all({ projects: [world.project.id] })).toEqual(['Alt görev', 'Görev']);
      expect(
        await all({ any: [{ projects: [world.project.id] }, { priorities: ['urgent'] }] }),
      ).toEqual(['Alt görev', 'Görev']);
      // An "or" set that names one project reads no other archived one through the set that names none.
      expect(
        await all({ any: [{ projects: [crypto.randomUUID()] }, { priorities: ['none'] }] }),
      ).toEqual(['Kalan', 'Atılan']);
    });
  });

  test('a guest let into projects reads it; one let into chat alone, or a stranger, is not answered; another workspace’s items are never there', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await anItem(world, 'Buradaki');
      const { id: elsewhere } = await db
        .insertInto('workspaces')
        .values({ name: 'Öteki', slug: aUniqueSlug('oteki') })
        .returning('id')
        .executeTakeFirstOrThrow();
      const outside = { ...world, workspaceId: elsewhere };
      const [hidden] = someItems([null], 1);
      if (hidden === undefined) throw new Error('no item');
      await keep(outside, [{ ...hidden, title: 'Oradaki' }]);
      expect(await titles(world, {}, 'gul')).toEqual(['Buradaki']);
      expect(await titles(world, { filter: { projects: [null] } })).toEqual([]);
      await db
        .updateTable('workspace_members')
        .set({ guest_modules: ['chat'] })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', person(world, 'gul').userId)
        .execute();
      for (const who of ['gul', 'stranger'])
        expect([who, (await ask(world, who, {})).status]).toEqual([who, 404]);
    });
  });

  test('refused by name: a filter that is no JSON, asks what one project alone can answer or cannot be read, and a cursor of the other order', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = crypto.randomUUID();
      const day = { kind: 'between', from: '2027-01-02', to: '2027-01-01' };
      for (const [field, query] of [
        ['filter', { filter: '{' }],
        ['filter', { filter: 'null' }],
        ['filter', { filter: '[]' }],
        ['filter', { filter: JSON.stringify({ statuses: [id] }) }],
        ['filter', { filter: JSON.stringify({ labels: [id] }) }],
        ['filter', { filter: JSON.stringify({ blocked: true }) }],
        ['filter', { filter: JSON.stringify({ due: day }) }],
        ['filter', { filter: JSON.stringify({ due: { kind: 'before', day: '0000-01-01' } }) }],
        ['filter', { filter: JSON.stringify({ any: [{ assignees: [] }, { makers: [id] }] }) }],
        ['filter', { filter: ' '.repeat(ALL_ITEMS_FILTER_MAX + 1) }],
        ['after', { after: id }],
        ['after', { sort: 'created', after: `none.${id}` }],
        ['after', { after: `2026-02-30.${id}` }],
        ['limit', { limit: '101' }],
      ] as const) {
        const path = `/all-items?${new URLSearchParams(query).toString()}`;
        const answer = await world.call('bob', 'GET', path);
        const { error } = answer.body as {
          error?: { details?: { fields?: Record<string, string> } };
        };
        expect([path, code(answer), Object.keys(error?.details?.fields ?? {})]).toEqual([
          path,
          [400, 'VALIDATION_FAILED'],
          [field],
        ]);
      }
    });
  });
});

describe('integration: the pages of every project’s items (D-550)', () => {
  test.each(['due', 'created'] as const)(
    'by %s: each item once, in order, many of one day among them, while others are made and deleted',
    async (sort) => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        const items = someItems([null], 40).map((item, at) => ({
          ...item,
          startsOn: null,
          dueOn: at % 4 === 0 ? null : addDays(TODAY, at % 3),
        }));
        await keep(world, items);
        const later = [...items].sort((a, b) =>
          sort === 'created'
            ? b.id.localeCompare(a.id)
            : (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.id.localeCompare(b.id),
        );
        expect(await everyPage(world, { sort, limit: 7 })).toEqual(later.map((item) => item.id));

        // The first, already read, goes; the last, not read yet, is deleted; and one is made at every step.
        const [first, last] = [later[0], later.at(-1)];
        if (first === undefined || last === undefined) throw new Error('no items');
        let step = 0;
        const seen = await everyPage(world, { sort, limit: 7 }, async () => {
          step += 1;
          await anItem(world, `Araya ${String(step)}`, {
            projectId: undefined,
            dueOn: addDays(TODAY, -5),
          });
          if (step > 1) return;
          await db.deleteFrom('work_items').where('id', 'in', [first.id, last.id]).execute();
        });
        const old = new Set(items.map((item) => item.id));
        expect(seen.filter((id) => old.has(id))).toEqual(
          later.filter((item) => item.id !== last.id).map((item) => item.id),
        );
        expect(new Set(seen).size).toBe(seen.length);
      });
    },
    30_000,
  );

  test('a page of many items asks the database no more often than a page of one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { db: counted, count } = countStatements(db);
      const context = await memberAtWork(db, person(world, 'bob').userId, world.workspaceId);
      const asked = async (): Promise<number> => {
        const before = count();
        await allItemsPage(counted, nextClock(), context, {});
        return count() - before;
      };
      await anItem(world, 'Bir');
      const one = await asked();
      for (const at of [2, 3, 4, 5, 6]) await anItem(world, `İş ${String(at)}`);
      expect(await asked()).toBe(one);
      expect(one).toBeGreaterThan(0);
    });
  });
});
