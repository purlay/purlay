/**
 * Which of many are judged, and how often (`turns.ts`): the outcome is that of judging everyone again in pass after pass, and the
 * work grows with the request and not with its square, in the worst order somebody can name the items in. Held by counted looks, never
 * by time. The plans are made in memory; the database is asked only for the two members they are judged for.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { WORK_ITEMS_PER_REQUEST_MAX, rankAfter } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { aWorld, person } from '../../../testing/trash-world';
import type { SiblingSet } from '../rank';
import { planDeletions, type DeletionFacts, type LinkEnds } from './deletions';
import {
  NotYet,
  accept,
  judge,
  type Change,
  type FarEnd,
  type HeldShape,
  type Plan,
} from './judge';
import { ordersOf } from './orders';
import { planChanges } from './plan';
import { ClosesCircle, waitsOf } from './waits';
import { grouped, worldOf, type HeldItem, type World } from './world';

const AT = new Date('2026-12-28T09:00:00.000Z');

/** An item of a test: a task, open and at the top of its project unless it says otherwise. */
interface Given {
  readonly id: string;
  readonly parent?: string;
  readonly stage?: true;
  readonly status?: 'todo' | 'doing' | 'done';
  readonly project?: string;
}

interface Setting {
  readonly items: readonly Given[];
  /** The first blocks the second. */
  readonly blocks?: readonly (readonly [string, string])[];
  readonly changes: readonly Change[];
  /** How many cards `doing` takes. */
  readonly room?: number;
  /** The projects the caller leads; an admin has every say, a member only over these. */
  readonly leads?: readonly string[];
}

const shape = (project: string, room: number | null): HeldShape => ({
  types: [
    { id: `${project} stage`, position: 0, contains: true },
    { id: `${project} task`, position: 1, contains: false },
  ],
  statuses: (['todo', 'doing', 'done'] as const).map((name, position) => ({
    id: `${project} ${name}`,
    position,
    category: name === 'done' ? 'done' : 'open',
    name,
    hardLimit: name === 'doing' ? room : null,
  })),
});

/** Counts what is asked of it. */
class CountedMap<Key, Value> extends Map<Key, Value> {
  readonly #asked: () => void;
  constructor(entries: Iterable<readonly [Key, Value]>, asked: () => void) {
    super();
    this.#asked = asked;
    for (const [key, value] of entries) super.set(key, value);
  }
  override get(key: Key): Value | undefined {
    this.#asked();
    return super.get(key);
  }
}

const heldOf = (items: readonly Given[]): readonly HeldItem[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const depthOf = ({ parent }: Given): number => {
    const above = parent === undefined ? undefined : byId.get(parent);
    return above === undefined ? 1 : depthOf(above) + 1;
  };
  let rank: string | null = null;
  return items.map((item, number) => {
    const { id, parent, stage, status = 'todo', project = 'p' } = item;
    rank = rankAfter(rank);
    return {
      id,
      project_id: project,
      type_id: `${project} ${stage === true ? 'stage' : 'task'}`,
      status_id: `${project} ${status}`,
      parent_id: parent ?? null,
      depth: depthOf(item),
      state: status === 'done' ? 'done' : 'open',
      number,
      title: id,
      priority: 'none',
      assignee_id: null,
      starts_on: null,
      due_on: null,
      estimate_minutes: null,
      rank,
      updated_at: AT,
    };
  });
};

/** Who asks: an owner, and a member who may lead some of the projects. */
let owner: WorkspaceContext;
let member: WorkspaceContext;

beforeAll(async () => {
  await withRollback(async (db) => {
    const world = await aWorld(db);
    const contextOf = async (name: 'oz' | 'bob'): Promise<WorkspaceContext> =>
      await requireWorkspaceMembership(db, person(world, name).userId, world.workspaceId);
    owner = await contextOf('oz');
    member = await contextOf('bob');
  });
});

afterAll(async () => {
  await closeIntegrationDatabase();
});

const countedWorld = (world: World, asked: () => void): World => ({
  find: (id): ReturnType<World['find']> => (asked(), world.find(id)),
  above: (id): ReturnType<World['above']> => (asked(), world.above(id)),
  openUnder: (id): ReturnType<World['openUnder']> => (asked(), world.openUnder(id)),
  heightOf: (id): ReturnType<World['heightOf']> => (asked(), world.heightOf(id)),
  branchOf: (id): ReturnType<World['branchOf']> => {
    const branch = world.branchOf(id);
    branch.forEach(asked);
    return branch;
  },
  put: (item): void => {
    asked();
    world.put(item);
  },
});

/** A plan as `hold.ts` reads one, of the setting; `judged` counts the turns, `looks` everything asked of the plan. */
const planOf = (
  { items, blocks = [], changes, room, leads }: Setting,
  count: { looks: number; judged: number } = { looks: 0, judged: 0 },
): Plan => {
  const asked = (): void => {
    count.looks += 1;
  };
  const held = heldOf(items);
  const byId = new Map(held.map((item) => [item.id, item]));
  const projects = [...new Set(held.map(({ project_id: id }) => id ?? ''))];
  const world = countedWorld(worldOf(held), asked);
  const endOf = (id: string): FarEnd => {
    const item = byId.get(id);
    if (item === undefined) throw new Error('a link of an item that is not there');
    return { id, project_id: item.project_id, state: item.state };
  };
  const linkOf = grouped(blocks, ([, blocked]) => blocked);
  const linksFrom = grouped(blocks, ([blocker]) => blocker);
  const named = new Set(changes.map(({ itemId }) => itemId));
  const doing = held.filter(({ status_id: id }) => id?.endsWith('doing') === true);
  const sets = grouped(held, (item) => `${item.project_id ?? ''} ${item.parent_id ?? ''}`);
  const setsRead: (readonly [SiblingSet, readonly HeldItem[]])[] = projects.flatMap((projectId) =>
    [null, ...held.map(({ id }) => id)].map(
      (parentId) =>
        [
          { projectId, parentId },
          (sets.get(`${projectId} ${parentId ?? ''}`) ?? []).map((row) =>
            // A look at a sibling, wherever it is made from.
            Object.defineProperty({ ...row }, 'id', { get: () => (asked(), row.id) }),
          ),
        ] as const,
    ),
  );
  return {
    context: leads === undefined ? owner : member,
    permissions: { holds: () => leads === undefined },
    items: new CountedMap(
      held.filter(({ id }) => named.has(id)).map((item) => [item.id, item]),
      () => {
        count.judged += 1;
      },
    ),
    held,
    projects: new Map(
      projects.map((id) => [
        id,
        { leadId: leads?.includes(id) === true ? member.userId : 'else', archived: false },
      ]),
    ),
    shapes: new Map(projects.map((id) => [id, shape(id, room ?? null)])),
    people: new Set(),
    blockers: new Map(
      [...linkOf].map(([id, links]) => [
        id,
        links.map(([blocker]) => ({
          ...endOf(blocker),
          title: blocker,
          number: null,
          key: null,
          archived_at: null,
        })),
      ]),
    ),
    dependants: new Map(
      [...linksFrom].map(([id, links]) => [id, links.map(([, blocked]) => endOf(blocked))]),
    ),
    worn: new Map(),
    labels: new Map(),
    values: new Map(),
    fields: { fields: new Map(), options: new Map(), people: new Set() },
    world,
    orders: ordersOf(setsRead),
    waits: waitsOf(
      blocks.map(([from, to]) => ({ from, to })),
      (id) => world.find(id)?.parent_id ?? null,
      named,
    ),
    cards: new CountedMap(
      room === undefined
        ? []
        : projects.map((id) => [
            `${id} doing`,
            doing.filter((item) => item.project_id === id).length,
          ]),
      asked,
    ),
  };
};

/** What was said of each, and the order they went in. */
interface Said {
  readonly outcomes: Readonly<Record<string, unknown>>;
  readonly went: readonly string[];
}

const byTurns = (setting: Setting): Said => {
  const { outcomes, accepted } = planChanges(planOf(setting), setting.changes);
  return {
    outcomes: Object.fromEntries(
      [...outcomes].map(([id, outcome]) => [
        id,
        outcome.kind === 'refused'
          ? outcome.error.body
          : outcome.kind === 'circle'
            ? outcome.path
            : outcome.kind,
      ]),
    ),
    went: accepted.map(({ after }) => after.id),
  };
};

/** The rule itself, at its full price: everyone refused is judged again in every pass, until a pass in which nobody goes. */
const passAfterPass = (setting: Setting): Said => {
  const plan = planOf(setting);
  const outcomes: Record<string, unknown> = {};
  const went: string[] = [];
  let waiting = [...setting.changes];
  for (let before = -1; went.length > before;) {
    before = went.length;
    waiting = waiting.filter((change) => {
      try {
        const judged = judge(plan, change);
        outcomes[change.itemId] = judged === null ? 'unchanged' : 'changed';
        if (judged !== null) {
          accept(plan, judged, change.set);
          went.push(change.itemId);
        }
        return false;
      } catch (error) {
        if (error instanceof ClosesCircle) outcomes[change.itemId] = error.path;
        else if (error instanceof NotYet) outcomes[change.itemId] = error.refusal.body;
        else if (error instanceof AppError) outcomes[change.itemId] = error.body;
        else throw error;
        return true;
      }
    });
  }
  return { outcomes, went };
};

/** Numbers that look random and are the same on every run. */
const numbersFrom = (seed: number): ((below: number) => number) => {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >> 8) % below;
  };
};

const aRandomSetting = (seed: number): Setting => {
  const number = numbersFrom(seed);
  const items: Given[] = [];
  for (let at = 0; at < 14; at += 1) {
    const stage = at < 3;
    const parents = items.filter(({ parent }) => {
      const above = items.find(({ id }) => id === parent);
      return parent === undefined || above?.parent === undefined;
    });
    const parent = stage || number(4) === 0 ? undefined : parents[number(parents.length)];
    const status = (['todo', 'doing', 'done'] as const)[number(3)];
    items.push({
      id: `i${String(at).padStart(2, '0')}`,
      ...(stage ? { stage } : {}),
      ...(parent === undefined ? {} : { parent: parent.id }),
      ...(status === undefined || (parent?.status === 'done' && status !== 'done')
        ? { status: 'done' as const }
        : { status }),
    });
  }
  const anyId = (): string => items[number(items.length)]?.id ?? '';
  // Blocks only from a lower one to a higher: what a project holds has no circle in it.
  const blocks = Array.from({ length: number(9) }, () => [anyId(), anyId()].toSorted()).filter(
    (link): link is [string, string] => link[0] !== link[1],
  );
  const mode = number(3);
  const order = items.map((item) => [number(1000), item] as const).toSorted(([a], [b]) => a - b);
  const changes = order.slice(0, 4 + number(11)).map(([, { id }]): Change => {
    const moves = mode === 2 || number(4) === 0;
    return {
      itemId: id,
      set: {
        ...(moves ? { parentId: number(5) === 0 ? null : anyId() } : {}),
        ...(moves && number(2) === 0 ? { after: number(4) === 0 ? null : anyId() } : {}),
        ...(!moves || number(5) === 0
          ? mode === 1
            ? { state: number(6) === 0 ? 'done' : 'open' }
            : number(3) === 0
              ? { status: `p ${number(2) === 0 ? 'doing' : 'todo'}` }
              : { state: 'done' }
          : {}),
      },
    };
  });
  return {
    items,
    blocks,
    changes,
    ...(number(2) === 0 ? { room: 1 + number(5) } : {}),
    ...(number(3) === 0 ? { leads: number(2) === 0 ? ['p'] : [] } : {}),
  };
};

const name = (at: number, kind = 'n'): string => `${kind}${String(at).padStart(5, '0')}`;
const several = <Made>(length: number, made: (at: number) => Made): Made[] =>
  Array.from({ length }, (_, at) => made(at));

/** The same request with its changes in an order that looks random. */
const shuffled = (setting: Setting): Setting => {
  const number = numbersFrom(7);
  return {
    ...setting,
    changes: setting.changes
      .map((change) => [number(1_000_000), change] as const)
      .toSorted(([a], [b]) => a - b)
      .map(([, change]) => change),
  };
};

/** Requests in which one more may go each pass, each named after the one it waits on. */
const WORST: Readonly<Record<string, (size: number) => Setting>> = {
  'moved among thousands of siblings, each after the next one named': (size) => ({
    items: [
      { id: 'from' },
      ...several(size, (at) => ({ id: name(at), parent: 'from' })),
      ...several(size * 9, (at) => ({ id: name(at, 'x') })),
    ],
    changes: several(size, (at) => ({
      itemId: name(at),
      set: { parentId: null, after: at + 1 === size ? null : name(at + 1) },
    })),
  }),
  'finished, each blocked by the next one named': (size) => ({
    items: several(size, (at) => ({ id: name(at) })),
    blocks: several(size - 1, (at) => [name(at + 1), name(at)] as const),
    changes: several(size, (at) => ({ itemId: name(at), set: { state: 'done' } })),
  }),
  'finished one a pass, under a stage named first that holds thousands': (size) => ({
    items: [
      { id: 'stage', stage: true },
      ...several(size, (at) => ({ id: name(at), parent: 'stage' })),
      ...several(size * 9, (at) => ({
        id: name(at, 'x'),
        parent: 'stage',
        status: 'done' as const,
      })),
    ],
    blocks: several(size - 1, (at) => [name(at + 1), name(at)] as const),
    changes: [
      { itemId: 'stage', set: { state: 'done' } },
      ...several(size, (at) => ({ itemId: name(at), set: { state: 'done' as const } })),
    ],
  }),
  'each under the next, and all of them too deep, beside a chain that goes one a pass': (size) => {
    const half = Math.floor(size / 2);
    return {
      items: [
        ...several(half, (at) => ({ id: name(at, 'top') })),
        ...several(half, (at) => ({ id: name(at, 'mid'), parent: name(at, 'top') })),
        ...several(half, (at) => ({ id: name(at, 'low'), parent: name(at, 'mid') })),
        { id: 'from' },
        ...several(half, (at) => ({ id: name(at), parent: 'from' })),
      ],
      changes: [
        ...several(half, (at) => ({
          itemId: name(at, 'mid'),
          set: { parentId: name((at + 1) % half, 'mid') },
        })),
        ...several(half, (at) => ({
          itemId: name(at),
          set: { parentId: null, after: at + 1 === half ? null : name(at + 1) },
        })),
      ],
    };
  },
  'put under what waits on them, beside a chain that goes one a pass': (size) => {
    const half = Math.floor(size / 2);
    return {
      items: [
        ...several(half, (at) => ({ id: name(at, 'a') })),
        ...several(half, (at) => ({ id: name(at, 'b') })),
        { id: 'from' },
        ...several(half, (at) => ({ id: name(at), parent: 'from' })),
      ],
      blocks: several(half, (at) => [name(at, 'b'), name(at, 'a')] as const),
      changes: [
        ...several(half, (at) => ({ itemId: name(at, 'a'), set: { parentId: name(at, 'b') } })),
        ...several(half, (at) => ({
          itemId: name(at),
          set: { parentId: null, after: at + 1 === half ? null : name(at + 1) },
        })),
      ],
    };
  },
};

const costOf = (setting: Setting): { readonly looks: number; readonly judged: number } => {
  const count = { looks: 0, judged: 0 };
  const plan = planOf(setting, count);
  count.looks = 0;
  count.judged = 0;
  planChanges(plan, setting.changes);
  return count;
};

describe('integration: the turns of a request of many', () => {
  test('come to what judging everyone again in every pass comes to, in the same order', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 3000; seed += 1) {
      const setting = aRandomSetting(seed);
      const said = byTurns(setting);
      expect({ seed, ...said }).toEqual({ seed, ...passAfterPass(setting) });
      for (const outcome of Object.values(said.outcomes))
        seen.add(
          Array.isArray(outcome)
            ? 'circle'
            : typeof outcome === 'string'
              ? outcome
              : (outcome as { readonly code: string }).code,
        );
    }
    // The random requests reach every reason to wait.
    for (const reason of [
      'changed',
      'unchanged',
      'circle',
      'BLOCKED_BY_OPEN_ITEM',
      'DEPTH_LIMIT',
      'CONTAINER_DONE',
      'BLOCKING_LEAD_REQUIRED',
      'STAGE_HAS_OPEN_ITEMS',
      'WIP_LIMIT_REACHED',
    ])
      expect([...seen]).toContain(reason);
  });

  test.each(Object.entries(WORST))('%s: the work grows with the request', (_, setting) => {
    for (const order of [(given: Setting): Setting => given, shuffled]) {
      const size = WORK_ITEMS_PER_REQUEST_MAX;
      const [half, whole] = [costOf(order(setting(size / 2))), costOf(order(setting(size)))];
      // Its own turn, one more once what it waited on went, and the last word to those refused for good.
      expect(whole.judged).toBeLessThanOrEqual(3 * (size + 1));
      expect(whole.looks).toBeLessThan(60 * size);
      expect(whole.looks).toBeLessThan(2.5 * half.looks);
    }
  });

  test('many waiting for room in one status are asked again only as it frees', () => {
    const half = WORK_ITEMS_PER_REQUEST_MAX / 2;
    const cost = costOf({
      items: [
        ...several(half, (at) => ({ id: name(at, 'w') })),
        ...several(half, (at) => ({ id: name(at), status: 'doing' as const })),
      ],
      blocks: several(half - 1, (at) => [name(at + 1), name(at)] as const),
      room: half,
      changes: [
        ...several(half, (at) => ({ itemId: name(at, 'w'), set: { status: 'p doing' } })),
        ...several(half, (at) => ({ itemId: name(at), set: { state: 'done' as const } })),
      ],
    });
    expect(cost.judged).toBeLessThanOrEqual(5 * half);
  });
});

describe('integration: the turns of deletions', () => {
  /** Tasks of a project the caller does not lead, each holding back the next one named, so that the last must go first. */
  const aChain = (size: number, asked: () => void): DeletionFacts => {
    const items = several(size, (at) => ({ id: name(at), project: 'theirs' }));
    const held = heldOf(items);
    const end = (id: string): LinkEnds['source'] => ({ id, state: 'open', project_id: 'theirs' });
    return {
      context: member,
      permissions: { holds: (_, permission) => permission !== 'projects.override-block' },
      named: held.map((item) => ({ ...item, created_by: member.userId })),
      world: countedWorld(worldOf(held), asked),
      projects: new Map([['theirs', { leadId: 'else', archived: false }]]),
      workspaceHeld: false,
      trashed: new Map(),
      links: several(size - 1, (at) => ({
        id: name(at, 'link'),
        kind: 'blocks' as const,
        source: end(name(at)),
        target: end(name(at + 1)),
      })),
    };
  };

  test('each going once what it holds back is gone, the work grows with the request', () => {
    const looksAt = (size: number): number => {
      let looks = 0;
      const { deletions, refused } = planDeletions(
        aChain(size, () => {
          looks += 1;
        }),
      );
      expect([deletions.length, refused.size]).toEqual([size, 0]);
      return looks;
    };
    const size = WORK_ITEMS_PER_REQUEST_MAX;
    expect(looksAt(size)).toBeLessThan(10 * size);
    expect(looksAt(size)).toBeLessThan(2.5 * looksAt(size / 2));
  });
});
