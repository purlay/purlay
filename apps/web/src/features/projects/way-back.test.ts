/**
 * What an Undo puts back where the change was made over an earlier one (#3139): asked of the shared change layer as a screen asks
 * it, from the row as it was drawn. What the server refused since is nothing to go back to; what it took is.
 */
import { describe, expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type {
  ChangedWorkItem,
  ChangedWorkItems,
  ProjectField,
  ProjectLabel,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import { conflictOf } from './conflict';
import { withShown, type ShownFields } from './fields/field-values';
import type { ManyChange } from './many-changes';
import { optimisticChanges, type ChangeOutcome } from './optimistic-change';
import { projectSnapshotKey, projectSnapshotQuery } from './project-store';
import { DOING, DONE, TODO, id, item, must, recordOf } from './testing/project-world';
import { moveStep } from './views/bulk-steps';
import { placeAfter, siblingBefore } from './views/manual-order';
import { wayBack, type WayBack } from './way-back';

const WORKSPACE = 'workspace';
const PROJECT = 'project';
const ONE = id(1);
const TWO = id(2);
const SEEN = '2026-11-30T09:00:00.000Z';
const LATER = '2026-11-30T12:00:00.000Z';
const NO = new ApiError(400, 'VALIDATION_FAILED', 'Refused.');
const LOST = new ApiError(0, 'NETWORK', 'lost');
const STALE = new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');

const LABELS = ['Acil', 'Bekliyor', 'Çatı'].map(
  (name, at): ProjectLabel =>
    ({ id: id(800 + at), name, tone: 'red', position: at }) as ProjectLabel,
);
const FIELDS = [
  {
    id: id(900),
    name: 'Segment',
    kind: 'select',
    options: ['Kurumsal', 'KOBİ', 'Bireysel'].map((name, at) => ({
      id: id(910 + at),
      name,
      tone: 'blue',
    })),
  },
  { id: id(901), name: 'Yer', kind: 'text' },
] as unknown as readonly ProjectField[];

const row = (itemId: string, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  ...item(1),
  id: itemId,
  parentId: null,
  statusId: TODO,
  state: 'open',
  updatedAt: SEEN,
  ...over,
});

interface Changing {
  readonly end: Promise<ChangeOutcome>;
  /** What an Undo of it puts back, asked when it is pressed. */
  readonly undo: () => ReturnType<typeof wayBack>;
}

interface World {
  readonly rowOf: (itemId?: string) => SnapshotItem;
  /** Changes the first item as it is drawn now; `back` is planned from that row. */
  readonly change: (
    shown: ShownFields,
    request: UpdateWorkItemRequest,
    back?: (drawn: SnapshotItem) => WayBack,
  ) => Changing;
  readonly changeMany: (asked: readonly ManyChange[]) => Promise<unknown>;
  readonly items: () => readonly SnapshotItem[];
  /** The oldest request not answered yet, answered. */
  readonly take: (over?: Partial<SnapshotItem>) => Promise<void>;
  readonly refuse: (why?: unknown) => Promise<void>;
  readonly answerMany: (results: ChangedWorkItems['results']) => Promise<void>;
  readonly loseMany: () => Promise<void>;
}

/** A screen's changes over a server whose answers are the test's, one request at a time. */
const aWorld = (
  rows: readonly SnapshotItem[] = [row(ONE), row(TWO)],
  /** What a read of an item, or of all, finds. */
  theirs: readonly SnapshotItem[] = [],
): World => {
  const client = new QueryClient();
  // Held as whoever reads a project's items holds them: its screen, New item's window, the read ahead.
  new QueryObserver(client, {
    ...projectSnapshotQuery(
      { projectSnapshot: () => Promise.reject(new Error('not read')) },
      WORKSPACE,
      PROJECT,
    ),
    enabled: false,
  }).subscribe(() => undefined);
  const queryKey = projectSnapshotKey(WORKSPACE, PROJECT);
  client.setQueryData<ProjectSnapshot>(queryKey, {
    projectId: PROJECT,
    items: [...rows],
    labels: LABELS,
    fields: [...FIELDS],
  });
  const waiting: {
    take: (over?: Partial<SnapshotItem>) => void;
    refuse: (why: unknown) => void;
  }[] = [];
  const manyWaiting: {
    take: (results: ChangedWorkItems['results']) => void;
    refuse: (why: unknown) => void;
  }[] = [];
  const items = (): readonly SnapshotItem[] =>
    must(client.getQueryData<ProjectSnapshot>(queryKey)).items;
  const rowOf = (itemId = ONE): SnapshotItem => must(items().find((each) => each.id === itemId));
  const changes = optimisticChanges({
    client,
    workspaceId: WORKSPACE,
    projectId: PROJECT,
    api: {
      updateWorkItem: (_workspace, itemId) => {
        const drawn = rowOf(itemId);
        return new Promise<ChangedWorkItem>((resolve, reject) => {
          waiting.push({
            take: (over) => {
              resolve({
                ...recordOf({ ...drawn, updatedAt: LATER, ...over }),
                projectId: PROJECT,
                previousUpdatedBy: null,
              });
            },
            refuse: reject,
          });
        });
      },
      changeWorkItems: () =>
        new Promise((resolve, reject) => {
          manyWaiting.push({
            take: (results) => {
              resolve({ results });
            },
            refuse: reject,
          });
        }),
    },
    read: (itemId) =>
      Promise.resolve({
        ...recordOf(must(theirs.find((each) => each.id === itemId))),
        projectId: PROJECT,
      }),
    readAll: () => Promise.resolve(theirs),
    onMoveBack: () => undefined,
  });
  const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  return {
    rowOf,
    change: (shown, request, back = (): WayBack => ({ shown: {}, request: {} })): Changing => {
      const drawn = rowOf();
      const planned = back(drawn);
      const end = changes.change(ONE, shown, request, 'now');
      return { end, undo: () => wayBack(drawn, planned, items()) };
    },
    changeMany: (asked): Promise<unknown> =>
      changes.changeMany(asked, { here: (): boolean => true }),
    items,
    take: async (over?: Partial<SnapshotItem>): Promise<void> => {
      must(waiting.shift()).take(over);
      await flush();
    },
    refuse: async (why: unknown = NO): Promise<void> => {
      must(waiting.shift()).refuse(why);
      await flush();
    },
    answerMany: async (results: ChangedWorkItems['results']): Promise<void> => {
      must(manyWaiting.shift()).take(results);
      await flush();
    },
    loseMany: async (): Promise<void> => {
      must(manyWaiting.shift()).refuse(LOST);
      await flush();
    },
  };
};

const stateOf = (statusId: string): SnapshotItem['state'] => (statusId === DONE ? 'done' : 'open');
const statusBack = ({ statusId, state }: SnapshotItem): WayBack => ({
  shown: { statusId, state },
  request: { status: statusId },
});
const toStatus = (world: World, statusId: string): ReturnType<World['change']> =>
  world.change({ statusId, state: stateOf(statusId) }, { status: statusId }, statusBack);
const TO_TODO = { shown: { statusId: TODO, state: 'open' }, request: { status: TODO } } as const;
const TO_DOING = { shown: { statusId: DOING, state: 'open' }, request: { status: DOING } } as const;

const changed = (itemId: string): ChangedWorkItems['results'][number] => ({
  itemId,
  outcome: 'changed',
  updatedAt: LATER,
});
const refused = (
  itemId: string,
  code: 'FORBIDDEN' | 'WORK_ITEM_CHANGED' = 'FORBIDDEN',
): ChangedWorkItems['results'][number] => ({
  itemId,
  outcome: 'refused',
  error: { code, message: 'no' },
});

describe('the Undo of a change made over an earlier one of the same field', () => {
  test('puts back what the server held where the earlier one was refused', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.refuse();
    expect(world.rowOf().statusId).toBe(DONE);
    await world.take();
    expect(second.undo()).toEqual(TO_TODO);
  });

  test('puts back the earlier one where it was taken', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.take({ statusId: DOING, state: 'open' });
    await world.take();
    expect(second.undo()).toEqual(TO_DOING);
  });

  test('of three, the one between refused, puts back the first', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    toStatus(world, TODO);
    const third = toStatus(world, DONE);
    await world.take({ statusId: DOING, state: 'open' });
    await world.refuse();
    await world.take();
    expect(third.undo()).toEqual(TO_DOING);
  });

  test('the change made between two refusals goes back past both', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    toStatus(world, DONE);
    await world.refuse();
    const third = world.change(
      { priority: 'high', statusId: DOING, state: 'open' },
      { priority: 'high', status: DOING },
      statusBack,
    );
    await world.refuse();
    await world.take();
    expect(third.undo()).toEqual(TO_TODO);
  });

  test('both refused, the row is as the server holds it, not as the first had drawn it', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    toStatus(world, DONE);
    await world.refuse();
    await world.refuse();
    expect(world.rowOf()).toMatchObject({ statusId: TODO, state: 'open' });
  });

  test('one that was lost on the way and landed all the same is what it goes back to', async () => {
    const landed = row(ONE, { statusId: DOING, updatedAt: LATER });
    const world = aWorld(undefined, [landed]);
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.refuse(LOST);
    await world.refuse(STALE);
    const end = await second.end;
    if (end.kind !== 'conflict') throw new Error(end.kind);
    expect(conflictOf(end.shown, end.current, { status: DONE }).both).toEqual([]);
    expect(second.undo()).toEqual(TO_DOING);
  });

  test('somebody else’s value, written meanwhile and then written over, is what it goes back to', async () => {
    const world = aWorld(undefined, [row(ONE, { priority: 'low', updatedAt: LATER })]);
    const back = ({ priority }: SnapshotItem): WayBack => ({
      shown: { priority },
      request: { priority },
    });
    world.change({ priority: 'high' }, { priority: 'high' }, back);
    const second = world.change({ priority: 'urgent' }, { priority: 'urgent' }, back);
    await world.refuse(STALE);
    await world.refuse(STALE);
    expect(second.undo()).toEqual({ shown: { priority: 'low' }, request: { priority: 'low' } });
  });
});

describe('a change over a refused one, met by somebody else’s write of another field', () => {
  const theirs = row(ONE, { title: 'Onların', updatedAt: LATER });

  test('conflicts with nothing of theirs: what it was made from is what the server held', async () => {
    const world = aWorld(undefined, [theirs]);
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.refuse();
    await world.refuse(STALE);
    const end = await second.end;
    if (end.kind !== 'conflict') throw new Error(end.kind);
    expect(conflictOf(end.shown, end.current, { status: DONE })).toEqual({
      theirs: ['title'],
      both: [],
    });
  });

  test('their own value, the same as the one refused here, is met as theirs', async () => {
    const world = aWorld(undefined, [row(ONE, { statusId: DOING, updatedAt: LATER })]);
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.refuse();
    await world.refuse(STALE);
    const end = await second.end;
    if (end.kind !== 'conflict') throw new Error(end.kind);
    expect(conflictOf(end.shown, end.current, { status: DONE }).both).toEqual(['statusId']);
  });

  test('of many, their own value, the same as the one refused here, is not written over', async () => {
    const world = aWorld(undefined, [row(ONE, { statusId: DOING, updatedAt: LATER })]);
    const to = (statusId: string): Promise<unknown> =>
      world.changeMany([
        {
          from: world.rowOf(),
          shown: { statusId, state: stateOf(statusId) },
          request: { status: statusId },
        },
      ]);
    void to(DOING);
    const second = to(DONE);
    await world.answerMany([refused(ONE)]);
    await world.answerMany([refused(ONE, 'WORK_ITEM_CHANGED')]);
    expect(await second).toMatchObject(new Map([[ONE, { kind: 'refused' }]]));
  });

  test('one lost that landed is no conflict, with another refused beside it', async () => {
    const world = aWorld(undefined, [row(ONE, { statusId: DOING, updatedAt: LATER })]);
    toStatus(world, DOING);
    world.change({ priority: 'high' }, { priority: 'high' });
    const third = toStatus(world, DONE);
    await world.refuse(LOST);
    await world.refuse();
    await world.refuse(STALE);
    const end = await third.end;
    if (end.kind !== 'conflict') throw new Error(end.kind);
    expect(conflictOf(end.shown, end.current, { status: DONE }).both).toEqual([]);
  });

  test('both met by it and sent again one after the other, the second goes back to the first', async () => {
    const world = aWorld(undefined, [theirs]);
    toStatus(world, DOING);
    const second = toStatus(world, DONE);
    await world.refuse(STALE);
    toStatus(world, DOING);
    await world.refuse(STALE);
    await world.take({ statusId: DOING, state: 'open' });
    expect(second.undo()).toEqual(TO_DOING);
  });

  test('of many, is sent again', async () => {
    const world = aWorld(undefined, [theirs]);
    const to = (statusId: string): Promise<unknown> =>
      world.changeMany([
        {
          from: world.rowOf(),
          shown: { statusId, state: stateOf(statusId) },
          request: { status: statusId },
        },
      ]);
    void to(DOING);
    const second = to(DONE);
    await world.answerMany([refused(ONE)]);
    await world.answerMany([refused(ONE, 'WORK_ITEM_CHANGED')]);
    await world.answerMany([changed(ONE)]);
    expect(await second).toEqual(new Map([[ONE, { kind: 'changed', updatedAt: LATER }]]));
  });
});

describe('the Undo of a change beside a refused one', () => {
  test('goes back past the refused one, with a change of another field taken between them', async () => {
    const world = aWorld();
    toStatus(world, DOING);
    world.change({ priority: 'high' }, { priority: 'high' });
    const third = toStatus(world, DONE);
    await world.refuse();
    await world.take({ statusId: TODO, state: 'open' });
    await world.take();
    expect(third.undo()).toEqual(TO_TODO);
  });

  test('planned from another row than the one drawn (Try again), goes back to what was planned', async () => {
    const world = aWorld([row(ONE, { dueOn: '2026-12-01' })]);
    world.change({ dueOn: '2026-12-02' }, { dueOn: '2026-12-02' });
    const seen = { shown: { dueOn: '2026-12-09' }, request: { dueOn: '2026-12-09' } };
    const second = world.change({ dueOn: '2026-12-05' }, { dueOn: '2026-12-05' }, () => seen);
    await world.refuse();
    await world.take();
    expect(second.undo()).toEqual(seen);
  });

  test('of another field, goes back to what was planned', async () => {
    const world = aWorld([row(ONE, { dueOn: '2026-12-01' })]);
    toStatus(world, DOING);
    const due = world.change({ dueOn: '2026-12-05' }, { dueOn: '2026-12-05' }, ({ dueOn }) => ({
      shown: { dueOn },
      request: { dueOn },
    }));
    await world.refuse();
    await world.take();
    expect(due.undo()).toEqual({
      shown: { dueOn: '2026-12-01' },
      request: { dueOn: '2026-12-01' },
    });
  });

  test('of labels, sends the ids of those the item wore', async () => {
    const world = aWorld([row(ONE, { labelRefs: [2] })]);
    const wear = (refs: number[]): ReturnType<World['change']> =>
      world.change(
        { labelRefs: refs },
        { labelIds: refs.map((at) => id(800 + at)) },
        ({ labelRefs = [] }) => ({
          shown: { labelRefs },
          request: { labelIds: labelRefs.map((at) => id(800 + at)) },
        }),
      );
    wear([0]);
    const second = wear([1]);
    await world.refuse();
    await world.take();
    expect(second.undo()).toEqual({ shown: { labelRefs: [2] }, request: { labelIds: [id(802)] } });
  });

  test('of a project’s fields, puts back the one the refused change set and leaves the other as planned', async () => {
    const world = aWorld([row(ONE, { values: { '0': 2, '1': 'Depo' } })]);
    world.change({ values: { '0': 0 } }, { fieldValues: { [id(900)]: id(910) } });
    const second = world.change(
      { values: { '0': 1, '1': null } },
      { fieldValues: { [id(900)]: id(911), [id(901)]: null } },
      ({ values }) => ({
        shown: { values: { '0': values?.['0'] ?? null, '1': values?.['1'] ?? null } },
        request: { fieldValues: { [id(900)]: id(910), [id(901)]: 'Depo' } },
      }),
    );
    await world.refuse();
    await world.take();
    expect(second.undo()).toEqual({
      shown: { values: { '0': 2, '1': 'Depo' } },
      request: { fieldValues: { [id(900)]: id(912), [id(901)]: 'Depo' } },
    });
  });
});

describe('the Undo of a move made over a refused one', () => {
  const [A, B] = [id(3), id(4)];
  const rows = [
    row(ONE, { parentId: A, rank: 'm' }),
    row(TWO, { parentId: A, rank: 'g' }),
    row(A, { rank: 'a' }),
    row(B, { rank: 'b' }),
  ];
  const under = (world: World, parentId: string | null): ReturnType<World['change']> =>
    world.change({ parentId }, { parentId }, (drawn) => {
      const was = drawn.parentId;
      const before = siblingBefore(world.items(), drawn);
      return (now) => {
        const { rank, after } = placeAfter(now, drawn.id, was, before);
        return {
          shown: { parentId: was, ...(rank === null ? {} : { rank }) },
          request: { parentId: was, ...(after === undefined ? {} : { after }) },
        };
      };
    });

  test('goes back under the parent it had, after the sibling it followed there', async () => {
    const world = aWorld(rows);
    under(world, B);
    const second = under(world, null);
    await world.refuse();
    await world.take();
    expect(second.undo()).toEqual({
      shown: { parentId: A, rank: 'm' },
      request: { parentId: A, after: TWO },
    });
  });

  test('the parent it had gone since, has no place to go back to', async () => {
    const world = aWorld([row(ONE, { parentId: A }), row(B)]);
    under(world, B);
    const second = under(world, null);
    await world.refuse();
    await world.take();
    expect(second.undo()).toBeNull();
  });

  test('among its siblings, goes back to the place it had, no parent named', async () => {
    const world = aWorld([
      row(ONE, { rank: 'b' }),
      row(TWO, { rank: 'd' }),
      row(A, { rank: 'f' }),
      row(B, { rank: 'h' }),
    ]);
    const step = (rank: string, after: string): ReturnType<World['change']> =>
      world.change({ rank }, { after }, (drawn) => {
        const before = siblingBefore(world.items(), drawn);
        return (now) => ({
          shown: {},
          request: { after: placeAfter(now, ONE, null, before).after ?? null },
        });
      });
    step('e', TWO);
    const second = step('g', A);
    await world.refuse();
    await world.take();
    expect(second.undo()).toEqual({ shown: { rank: 'b' }, request: { after: null } });
  });

  test('two moved together go back in the order they had', async () => {
    const [X, A1, A2, Y] = [id(10), id(11), id(12), id(13)];
    const world = aWorld([
      row(A, { rank: 'a' }),
      row(B, { rank: 'b' }),
      row(X, { rank: 'd' }),
      row(A1, { rank: 'h' }),
      row(A2, { rank: 'm' }),
      row(Y, { rank: 'y' }),
    ]);
    const move = (parentId: string): { drawn: SnapshotItem; back: WayBack }[] => {
      const steps = [A1, A2].map((each) => {
        const drawn = world.rowOf(each);
        return { drawn, step: moveStep(world.items(), drawn, parentId) };
      });
      void world.changeMany(
        steps.map(({ drawn, step: { shown, request } }) => ({ from: drawn, shown, request })),
      );
      return steps.map(({ drawn, step }) => ({ drawn, back: step.back }));
    };
    move(A);
    const second = move(B);
    await world.answerMany([refused(A1), refused(A2)]);
    await world.answerMany([changed(A1), changed(A2)]);
    // As the Undo of many plans them: each from the items as those before it leave them.
    let items = world.items();
    const sent = second.map(({ drawn, back }) => {
      const to = must(wayBack(drawn, back, items));
      items = items.map((each) => (each.id === drawn.id ? withShown(each, to.shown) : each));
      return to.request;
    });
    expect(sent).toEqual([
      { parentId: null, after: X },
      { parentId: null, after: A1 },
    ]);
  });
});

describe('the Undo of a change of many made over a refused one', () => {
  const given = (from: SnapshotItem, priority: SnapshotItem['priority']): ManyChange => ({
    from,
    shown: { priority },
    request: { priority },
  });
  const backOf = (world: World, drawn: SnapshotItem): ReturnType<typeof wayBack> =>
    wayBack(
      drawn,
      { shown: { priority: drawn.priority }, request: { priority: drawn.priority } },
      world.items(),
    );

  test('each goes back to what the server held of it: the one refused before, and the one taken', async () => {
    const world = aWorld();
    void world.changeMany([given(world.rowOf(ONE), 'high'), given(world.rowOf(TWO), 'high')]);
    const [one, two] = [world.rowOf(ONE), world.rowOf(TWO)];
    void world.changeMany([given(one, 'low'), given(two, 'low')]);
    await world.answerMany([refused(ONE), changed(TWO)]);
    expect([world.rowOf(ONE).priority, world.rowOf(TWO).priority]).toEqual(['low', 'low']);
    await world.answerMany([changed(ONE), changed(TWO)]);
    expect(backOf(world, one)?.request).toEqual({ priority: 'none' });
    expect(backOf(world, two)?.request).toEqual({ priority: 'high' });
  });

  test('sent again over somebody else’s change, goes back to what was read', async () => {
    const world = aWorld(undefined, [row(ONE, { priority: 'high', updatedAt: LATER })]);
    void world.changeMany([given(world.rowOf(ONE), 'high')]);
    const one = world.rowOf(ONE);
    void world.changeMany([given(one, 'low')]);
    // The first landed, and its answer was lost; so was that of its being asked again.
    await world.loseMany();
    await world.loseMany();
    await world.answerMany([refused(ONE, 'WORK_ITEM_CHANGED')]);
    await world.answerMany([changed(ONE)]);
    expect(backOf(world, one)?.request).toEqual({ priority: 'high' });
  });
});
