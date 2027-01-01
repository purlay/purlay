/**
 * Many items changed in one request come to what single changes sent one after another come to (D-511): the same rows, trail, facts
 * and refusals, word for word. Each scenario is run both ways from one savepoint, the single way judging again what it was refused
 * as long as something else went through, as the request does.
 *
 * The last test holds the list of refusals whole: a rule added to an item's change has a scenario here, or a reason it cannot reach
 * a change of many.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { messageId, type ProjectDetail, type WorkItem } from '@purlay/types';
import { NOW } from '../../../testing/doubles';
import { bothWays, changeMany, outcomes, type ItemChange } from '../../../testing/many-world';
import {
  aBranch,
  aWorld,
  anItem,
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

/** Changes the items in one request and each by its own, and holds the two to one end; answers what became of each. */
const changedBothWays = async (
  world: World,
  who: string,
  changes: readonly ItemChange[],
): Promise<readonly string[]> =>
  outcomes(
    await bothWays(
      world,
      async () => await changeMany(world, who, changes),
      changes.map(({ itemId, set, expectedUpdatedAt }) => ({
        itemId,
        send: async (): Promise<Answer> =>
          await world.call(who, 'PATCH', `/work-items/${itemId}`, {
            ...set,
            ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
          }),
      })),
    ),
  );

const secondOpen = (project: ProjectDetail): string => {
  const status = project.statuses.filter(({ category }) => category === 'open')[1];
  if (status === undefined) throw new Error('no second open status');
  return status.id;
};

const blocks = async (world: World, source: WorkItem, target: WorkItem): Promise<void> => {
  const answer = await world.call('oz', 'POST', `/work-items/${source.id}/links`, {
    kind: 'blocks',
    otherId: target.id,
  });
  expect(answer.status).toBe(201);
};

const several = async (world: World, count: number, more = {}): Promise<readonly WorkItem[]> => {
  const items: WorkItem[] = [];
  for (let at = 0; at < count; at += 1) items.push(await anItem(world, `İş ${String(at)}`, more));
  return items;
};

const setEach = (items: readonly WorkItem[], set: ItemChange['set']): ItemChange[] =>
  items.map(({ id }) => ({ itemId: id, set }));

interface Scenario {
  readonly name: string;
  readonly who?: string;
  readonly make: (world: World) => Promise<readonly ItemChange[]>;
  readonly comesTo: readonly string[];
}

/** The refusals of an item's change that these scenarios meet, read off `comesTo`. */
const SCENARIOS: readonly Scenario[] = [
  {
    name: 'a status, a priority, an assignee and dates for several items, and what each is told and recorded as',
    make: async (world): Promise<ItemChange[]> => {
      const items = await several(world, 3);
      return [
        {
          itemId: items[0]?.id ?? '',
          set: { status: secondOpen(world.project), priority: 'high', estimateMinutes: 90 },
        },
        {
          itemId: items[1]?.id ?? '',
          set: {
            assigneeId: person(world, 'mel').userId,
            dueOn: '2026-10-05',
            startsOn: '2026-10-01',
          },
        },
        {
          itemId: items[2]?.id ?? '',
          set: { state: 'done', assigneeId: person(world, 'mel').userId },
        },
      ];
    },
    comesTo: ['changed', 'changed', 'changed'],
  },
  {
    name: 'an item given away leaves the plan of the one who had it',
    make: async (world): Promise<ItemChange[]> => {
      const mel = person(world, 'mel').userId;
      const items = await several(world, 2, { assigneeId: mel });
      for (const { id } of items)
        expect(
          (await world.call('mel', 'PUT', `/my-work/placements/${id}`, { section: 'today' }))
            .status,
        ).toBe(200);
      return [
        { itemId: items[0]?.id ?? '', set: { assigneeId: null } },
        { itemId: items[1]?.id ?? '', set: { priority: 'low' } },
      ];
    },
    comesTo: ['changed', 'changed'],
  },
  {
    name: 'a stage named before its items and theirs before their sub-items finish together, by its lead',
    who: 'lena',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      return setEach([stage, task, sub], { state: 'done' });
    },
    comesTo: ['changed', 'changed', 'changed'],
  },
  {
    name: 'a stage with an item left open is refused for it, and the rest go through',
    who: 'lena',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      await anItem(world, 'Kalan', { parentId: stage.id });
      return setEach([stage, task, sub], { state: 'done' });
    },
    comesTo: ['STAGE_HAS_OPEN_ITEMS', 'changed', 'changed'],
  },
  {
    name: 'a stage is closed by its lead or an admin alone',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      return setEach([stage, task, sub], { state: 'done' });
    },
    comesTo: ['FORBIDDEN', 'changed', 'changed'],
  },
  {
    name: 'an item reopens under a done one only once that one is open',
    who: 'lena',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      for (const item of [sub, task, stage])
        await world.call('lena', 'PATCH', `/work-items/${item.id}`, { state: 'done' });
      const other = await anItem(
        world,
        'Öbür aşama',
        { typeId: typeId(world.project, true) },
        'lena',
      );
      const under = await anItem(world, 'Altındaki', { parentId: other.id });
      for (const item of [under, other])
        await world.call('lena', 'PATCH', `/work-items/${item.id}`, { state: 'done' });
      return setEach([sub, task, stage, under], { state: 'open' });
    },
    comesTo: ['changed', 'changed', 'changed', 'CONTAINER_DONE'],
  },
  {
    name: 'a chain of blockers named from its end finishes, and one whose blocker is not named does not',
    make: async (world): Promise<ItemChange[]> => {
      const [first, second, third, left, held] = await several(world, 5);
      if (!first || !second || !third || !left || !held) throw new Error('no items');
      await blocks(world, first, second);
      await blocks(world, second, third);
      await blocks(world, left, held);
      return setEach([third, second, first, held], { state: 'done' });
    },
    comesTo: ['changed', 'changed', 'changed', 'BLOCKED_BY_OPEN_ITEM'],
  },
  {
    name: 'a blocker of something done reopens by the say of that one’s lead, or once it is open too',
    make: async (world): Promise<ItemChange[]> => {
      const [blocker, waiting, other, done] = await several(world, 4);
      if (!blocker || !waiting || !other || !done) throw new Error('no items');
      await blocks(world, blocker, waiting);
      await blocks(world, other, done);
      for (const item of [blocker, waiting, other, done])
        await world.call('oz', 'PATCH', `/work-items/${item.id}`, { state: 'done' });
      return setEach([blocker, waiting, other], { status: statusId(world.project, 'open') });
    },
    comesTo: ['changed', 'changed', 'BLOCKING_LEAD_REQUIRED'],
  },
  {
    name: 'those who waited are told once nothing open blocks them',
    make: async (world): Promise<ItemChange[]> => {
      const [one, two, waiting, still] = await several(world, 4, {
        assigneeId: person(world, 'mel').userId,
      });
      if (!one || !two || !waiting || !still) throw new Error('no items');
      await blocks(world, one, waiting);
      await blocks(world, two, waiting);
      await blocks(world, two, still);
      await blocks(world, await anItem(world, 'Açık engel'), still);
      return setEach([one, two], { state: 'done' });
    },
    comesTo: ['changed', 'changed'],
  },
  {
    name: 'a status takes as many cards as its hard limit has room for, one that leaves making room',
    make: async (world): Promise<ItemChange[]> => {
      const limited = secondOpen(world.project);
      const items = await several(world, 4);
      const [inside, ...rest] = items;
      if (inside === undefined) throw new Error('no items');
      await world.call('bob', 'PATCH', `/work-items/${inside.id}`, { status: limited });
      await world.db
        .updateTable('project_statuses')
        .set({ wip_limit: 2, wip_mode: 'hard' })
        .where('id', '=', limited)
        .execute();
      return [
        ...setEach(rest, { status: limited }),
        { itemId: inside.id, set: { status: statusId(world.project, 'open') } },
      ];
    },
    comesTo: ['changed', 'changed', 'WIP_LIMIT_REACHED', 'changed'],
  },
  {
    name: 'items go under a parent with their own, last or where they are asked, and out of it',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      const other = await anItem(
        world,
        'Başka aşama',
        { typeId: typeId(world.project, true) },
        'lena',
      );
      const [one, two, three] = await several(world, 3, { parentId: other.id });
      if (!one || !two || !three) throw new Error('no items');
      return [
        { itemId: task.id, set: { parentId: other.id, after: one.id } },
        { itemId: two.id, set: { parentId: stage.id } },
        { itemId: three.id, set: { parentId: stage.id, after: null } },
        { itemId: one.id, set: { parentId: null } },
        { itemId: sub.id, set: { priority: 'low' } },
      ];
    },
    comesTo: ['changed', 'changed', 'changed', 'changed', 'changed'],
  },
  {
    name: 'an order put back whole, each after the one before it',
    make: async (world): Promise<ItemChange[]> => {
      const items = await several(world, 6);
      const turned = items.toReversed();
      return turned.map(({ id }, at) => ({
        itemId: id,
        set: { after: turned[at - 1]?.id ?? null },
      }));
    },
    comesTo: ['changed', 'changed', 'changed', 'changed', 'changed', 'unchanged'],
  },
  {
    name: 'an item goes after one that comes under the same parent later in the request',
    make: async (world): Promise<ItemChange[]> => {
      const stage = await anItem(world, 'Aşama', { typeId: typeId(world.project, true) }, 'lena');
      const [one, two] = await several(world, 2);
      if (!one || !two) throw new Error('no items');
      return [
        { itemId: two.id, set: { parentId: stage.id, after: one.id } },
        { itemId: one.id, set: { parentId: stage.id } },
      ];
    },
    comesTo: ['changed', 'changed'],
  },
  {
    name: 'a branch too tall for its new parent, one put under itself, a stage inside another, a parent that is not there',
    who: 'oz',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task, sub } = await aBranch(world);
      const [first] = await several(world, 1);
      const holder = await anItem(world, 'Tutan', { parentId: stage.id });
      const other = await anItem(world, 'Diğer', { typeId: typeId(world.project, true) }, 'lena');
      if (first === undefined) throw new Error('no item');
      return [
        { itemId: task.id, set: { parentId: holder.id } },
        { itemId: holder.id, set: { parentId: holder.id } },
        { itemId: other.id, set: { parentId: stage.id } },
        { itemId: first.id, set: { parentId: anId() } },
        { itemId: sub.id, set: { after: sub.id } },
      ];
    },
    comesTo: [
      'DEPTH_LIMIT',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
    ],
  },
  {
    name: 'a parent that already waits on the item, through a link and through the one it is under',
    who: 'oz',
    make: async (world): Promise<ItemChange[]> => {
      const { stage, task } = await aBranch(world);
      const [moved, middle, free] = await several(world, 3);
      if (!moved || !middle || !free) throw new Error('no items');
      await blocks(world, stage, middle);
      await blocks(world, middle, moved);
      return [
        { itemId: moved.id, set: { parentId: task.id } },
        { itemId: free.id, set: { parentId: task.id } },
      ];
    },
    comesTo: ['LINK_CYCLE', 'changed'],
  },
  {
    name: 'labels in their order, the project’s own, and off',
    make: async (world): Promise<ItemChange[]> => {
      const labels: string[] = [];
      for (const name of ['Acil', 'Müşteri']) {
        const id = anId();
        const made = await world.call('lena', 'POST', `/projects/${world.project.id}/labels`, {
          id,
          name,
        });
        expect(made.status).toBe(201);
        labels.push(id);
      }
      const items = await several(world, 4);
      await world.call('bob', 'PATCH', `/work-items/${items[2]?.id ?? ''}`, { labelIds: labels });
      return [
        { itemId: items[0]?.id ?? '', set: { labelIds: labels } },
        { itemId: items[1]?.id ?? '', set: { labelIds: [anId()] } },
        { itemId: items[2]?.id ?? '', set: { labelIds: [] } },
        { itemId: items[3]?.id ?? '', set: { labelIds: [] } },
      ];
    },
    comesTo: ['changed', 'VALIDATION_FAILED', 'changed', 'unchanged'],
  },
  {
    name: 'a value of each kind of field, one cleared, one its field does not take',
    make: async (world): Promise<ItemChange[]> => {
      const fieldOf = async (body: object): Promise<string> => {
        const id = anId();
        const made = await world.call('lena', 'POST', `/projects/${world.project.id}/fields`, {
          id,
          ...body,
        });
        expect(made.status).toBe(201);
        return id;
      };
      const [red, blue] = [anId(), anId()];
      const text = await fieldOf({ name: 'Müşteri', kind: 'text' });
      const day = await fieldOf({ name: 'Teslim', kind: 'date' });
      const who = await fieldOf({ name: 'Onaylayan', kind: 'person' });
      const many = await fieldOf({
        name: 'Renk',
        kind: 'multi_select',
        options: [
          { id: red, name: 'Kırmızı' },
          { id: blue, name: 'Mavi' },
        ],
      });
      const items = await several(world, 8);
      await world.call('bob', 'PATCH', `/work-items/${items[4]?.id ?? ''}`, {
        fieldValues: { [text]: 'Şimşek A.Ş.' },
      });
      const values: readonly NonNullable<ItemChange['set']['fieldValues']>[] = [
        { [text]: ' Öztürk ' },
        { [day]: '2026-10-29' },
        { [who]: person(world, 'mel').userId },
        { [many]: [blue, red] },
        { [text]: null },
        { [who]: person(world, 'stranger').userId },
        { [many]: [anId()] },
        { [anId()]: 'yok' },
      ];
      return values.map((fieldValues, at) => ({
        itemId: items[at]?.id ?? '',
        set: { fieldValues },
      }));
    },
    comesTo: [
      'changed',
      'changed',
      'changed',
      'changed',
      'changed',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
    ],
  },
  {
    name: 'dates out of order, a status of no project, a status and a state at once, a person who is not here',
    make: async (world): Promise<ItemChange[]> => {
      const items = await several(world, 5);
      const [late, stranger, both, wrong, early] = items;
      if (!late || !stranger || !both || !wrong || !early) throw new Error('no items');
      await world.call('bob', 'PATCH', `/work-items/${early.id}`, { startsOn: '2026-10-10' });
      return [
        { itemId: late.id, set: { startsOn: '2026-10-10', dueOn: '2026-10-01' } },
        { itemId: stranger.id, set: { assigneeId: person(world, 'stranger').userId } },
        { itemId: both.id, set: { state: 'done', status: statusId(world.project, 'done') } },
        { itemId: wrong.id, set: { status: anId() } },
        { itemId: early.id, set: { dueOn: '2026-10-01' } },
      ];
    },
    comesTo: [
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
    ],
  },
  {
    name: 'an item of no project takes a state and none of what only a project gives',
    make: async (world): Promise<ItemChange[]> => {
      const loose: WorkItem[] = [];
      for (const title of ['Not', 'Not 2', 'Not 3', 'Not 4', 'Not 5', 'Not 6'])
        loose.push((await world.call('bob', 'POST', '/work-items', { title })).body as WorkItem);
      const sets: readonly ItemChange['set'][] = [
        { state: 'done', priority: 'urgent' },
        { status: statusId(world.project, 'open') },
        { parentId: loose[0]?.id ?? '' },
        { after: null },
        { labelIds: [anId()] },
        { fieldValues: { [anId()]: 'x' } },
      ];
      return sets.map((set, at) => ({ itemId: loose[at]?.id ?? '', set }));
    },
    comesTo: [
      'changed',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
      'VALIDATION_FAILED',
    ],
  },
  {
    name: 'an item changed since it was read, one in the trash, one that never was, one of an archived project',
    make: async (world): Promise<ItemChange[]> => {
      const [stale, gone, fresh] = await several(world, 3);
      if (!stale || !gone || !fresh) throw new Error('no items');
      await world.call('mel', 'PATCH', `/work-items/${stale.id}`, { priority: 'high' });
      await deleted(world, gone);
      const other = (
        await world.call('oz', 'POST', '/projects', {
          templateId: 'simple-list',
          name: 'Arşiv',
          startsOn: '2026-09-07',
        })
      ).body as ProjectDetail;
      const shelved = await anItem(world, 'Rafta', { projectId: other.id }, 'oz');
      expect(
        (await world.call('oz', 'PATCH', `/projects/${other.id}`, { archived: true })).status,
      ).toBe(200);
      return [
        { itemId: stale.id, expectedUpdatedAt: stale.updatedAt, set: { priority: 'low' } },
        { itemId: gone.id, set: { priority: 'low' } },
        { itemId: anId(), set: { priority: 'low' } },
        { itemId: shelved.id, set: { priority: 'low' } },
        { itemId: fresh.id, expectedUpdatedAt: fresh.updatedAt, set: { priority: 'low' } },
      ];
    },
    comesTo: [
      'WORK_ITEM_CHANGED',
      'WORK_ITEM_NOT_FOUND',
      'WORK_ITEM_NOT_FOUND',
      'PROJECT_ARCHIVED',
      'changed',
    ],
  },
];

/** The refusals the rules of an item's change can give that no change of many can meet, each with why. */
const NOT_OF_MANY: Readonly<Record<string, string>> = {
  PROJECT_ITEMS_LIMIT: 'a change of many moves nothing into another project',
  WORK_ITEMS_LIMIT: 'a change of many makes no item',
  WORK_ITEM_ID_REUSED: 'a change of many makes no item, so none under an id a client chose',
  WAIT_GRAPH_TOO_LARGE: 'twenty thousand items deep: held on the walk itself (`many-plan.test.ts`)',
  LINK_NOT_FOUND: 'a link’s own routes',
  LINKS_LIMIT: 'a link’s own routes',
  LINK_EXISTS: 'a link’s own routes',
};

/** The files a change of an item is judged in. */
const RULES = [
  'blocking',
  'gate',
  'item-fields',
  'item-labels',
  'item-row',
  'links',
  'place',
  'rank',
  'wip-limit',
  'write-rule',
];

describe('integration: many changed at once come to what one after another come to', () => {
  for (const { name, who = 'bob', make, comesTo } of SCENARIOS)
    test(name, async () => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        expect(await changedBothWays(world, who, await make(world))).toEqual([...comesTo]);
      });
    });

  test('every refusal of the rules is met by a scenario, or cannot reach a change of many', async () => {
    const met = new Set(SCENARIOS.flatMap(({ comesTo }) => comesTo));
    const codes = new Set<string>();
    for (const file of RULES) {
      const source = await Bun.file(new URL(`../${file}.ts`, import.meta.url)).text();
      for (const [, code = ''] of source.matchAll(/code: '([A-Z_]+)'/g)) codes.add(code);
    }
    expect(codes.size).toBeGreaterThan(10);
    expect([...codes].filter((code) => !met.has(code) && !(code in NOT_OF_MANY))).toEqual([]);
  });
});
