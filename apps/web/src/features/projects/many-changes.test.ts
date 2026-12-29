/**
 * Many items changed together (D-511) as the screen holds them: shown at once, never over somebody else's write, in turn with the
 * person's own edits, and ended with its person. The server's answers are the test's, one request at a time.
 */
import { describe, expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type {
  ChangeWorkItemsRequest,
  ChangedWorkItem,
  ChangedWorkItems,
  ProjectSnapshot,
  SnapshotItem,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import type { ManyChange, ManyChangeEnd } from './many-changes';
import { optimisticChanges } from './optimistic-change';
import { projectSnapshotKey } from './project-store';
import { id, item, recordOf } from './testing/project-world';

const WORKSPACE = 'workspace';
const PROJECT = 'project';
const SEEN = '2026-11-30T09:00:00.000Z';
const NOW = '2026-11-30T10:00:00.000Z';
const LATER = '2026-11-30T11:00:00.000Z';
const [ONE, TWO, THREE] = [id(1), id(2), id(3)];
const [AYSE, BORA, ME] = [id(501), id(502), id(503)];

const row = (itemId: string, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  ...item(1),
  id: itemId,
  updatedAt: SEEN,
  ...over,
});

type Results = ChangedWorkItems['results'];
const changed = (itemId: string, updatedAt = NOW): Results[number] => ({
  itemId,
  outcome: 'changed',
  updatedAt,
});
const stale = (itemId: string): Results[number] => ({
  itemId,
  outcome: 'refused',
  error: { code: 'WORK_ITEM_CHANGED', message: 'changed' },
});
const LOST = new ApiError(0, 'NETWORK', 'lost');

const aWorld = ({
  rows = [row(ONE), row(TWO), row(THREE)],
  theirs = [],
}: {
  readonly rows?: readonly SnapshotItem[];
  /** What a read of every row finds. */
  readonly theirs?: readonly SnapshotItem[];
} = {}): {
  readonly changes: ReturnType<typeof optimisticChanges>;
  readonly rowOf: (itemId: string) => SnapshotItem | undefined;
  readonly many: { readonly input: ChangeWorkItemsRequest; answer: (results: Results) => void }[];
  readonly single: {
    readonly guard: string | undefined;
    answer: (item: ChangedWorkItem) => void;
  }[];
  readonly refuseMany: (failure: unknown) => void;
  readonly movedBack: string[];
  readonly reads: () => number;
} => {
  const client = new QueryClient();
  const queryKey = projectSnapshotKey(WORKSPACE, PROJECT);
  client.setQueryData<ProjectSnapshot>(queryKey, { projectId: PROJECT, items: [...rows] });
  let reads = 0;
  // A screen reads the rows: only then does a read owed go out.
  new QueryObserver<ProjectSnapshot>(client, {
    queryKey,
    staleTime: Infinity,
    queryFn: (): Promise<ProjectSnapshot> => {
      reads += 1;
      return Promise.resolve(
        client.getQueryData<ProjectSnapshot>(queryKey) ?? { projectId: PROJECT, items: [] },
      );
    },
  }).subscribe(() => undefined);
  const many: {
    input: ChangeWorkItemsRequest;
    answer: (results: Results) => void;
    refuse: (failure: unknown) => void;
  }[] = [];
  const single: { guard: string | undefined; answer: (item: ChangedWorkItem) => void }[] = [];
  const movedBack: string[] = [];
  const changes = optimisticChanges({
    client,
    workspaceId: WORKSPACE,
    projectId: PROJECT,
    api: {
      updateWorkItem: (_workspace, _itemId, request) =>
        new Promise((resolve) =>
          single.push({ guard: request.expectedUpdatedAt, answer: resolve }),
        ),
      changeWorkItems: (_workspace, input) =>
        new Promise((resolve, reject) =>
          many.push({
            input,
            answer: (results): void => {
              resolve({ results });
            },
            refuse: reject,
          }),
        ),
    },
    read: () => Promise.reject(new Error('not read')),
    readAll: () => Promise.resolve([...theirs]),
    onMoveBack: (itemId) => movedBack.push(itemId),
  });
  return {
    changes,
    rowOf: (itemId) =>
      client.getQueryData<ProjectSnapshot>(queryKey)?.items.find((each) => each.id === itemId),
    many,
    single,
    refuseMany: (failure): void => {
      many.at(-1)?.refuse(failure);
    },
    movedBack,
    reads: () => reads,
  };
};

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};
const here = (): boolean => true;
const toAyse = (from: SnapshotItem): ManyChange => ({
  from,
  shown: { assigneeId: AYSE },
  request: { assigneeId: AYSE },
});
const kindsOf = (ends: ReadonlyMap<string, ManyChangeEnd>): readonly string[] =>
  [...ends.values()].map((end) => end.kind);

describe('many items changed together', () => {
  test('every row is as asked before the request is answered, each guarded by what was seen; the refused one goes back', async () => {
    const world = aWorld();
    const run = world.changes.changeMany([toAyse(row(ONE)), toAyse(row(TWO))], { here });
    expect([ONE, TWO, THREE].map((each) => world.rowOf(each)?.assigneeId)).toEqual([
      AYSE,
      AYSE,
      null,
    ]);
    await flush();
    expect(world.many[0]?.input.changes).toEqual([
      { itemId: ONE, expectedUpdatedAt: SEEN, set: { assigneeId: AYSE } },
      { itemId: TWO, expectedUpdatedAt: SEEN, set: { assigneeId: AYSE } },
    ]);
    world.many[0]?.answer([
      changed(ONE),
      {
        itemId: TWO,
        outcome: 'refused',
        error: { code: 'WORK_ITEM_NOT_FOUND', message: 'gone' },
      },
    ]);
    expect(kindsOf(await run)).toEqual(['changed', 'refused']);
    expect(world.rowOf(ONE)).toMatchObject({ assigneeId: AYSE, updatedAt: NOW });
    expect(world.rowOf(TWO)).toMatchObject({ assigneeId: null, updatedAt: SEEN });
    expect(world.movedBack).toEqual([TWO]);
    expect(world.reads()).toBe(1);
  });

  test('somebody else’s value is never overwritten: another field’s change lets it go on, the same field’s stays theirs', async () => {
    const theirs = [
      row(ONE, { title: 'Ayşe’nin adı', updatedAt: LATER }),
      row(TWO, { assigneeId: BORA, updatedAt: LATER }),
    ];
    const world = aWorld({ theirs });
    const run = world.changes.changeMany([toAyse(row(ONE)), toAyse(row(TWO))], { here });
    await flush();
    world.many[0]?.answer([stale(ONE), stale(TWO)]);
    await flush();
    expect(world.many[1]?.input.changes).toEqual([
      { itemId: ONE, expectedUpdatedAt: LATER, set: { assigneeId: AYSE } },
    ]);
    world.many[1]?.answer([changed(ONE, '2026-11-30T12:00:00.000Z')]);
    const ends = await run;
    expect(kindsOf(ends)).toEqual(['changed', 'refused']);
    expect(ends.get(TWO)).toMatchObject({ failure: { code: 'WORK_ITEM_CHANGED' } });
    expect(world.many).toHaveLength(2);
  });

  test('a value the person did not see is not written over, their own last write or not; one that is so already is left as it is', async () => {
    const theirs = [
      row(ONE, { assigneeId: BORA, updatedAt: LATER, updatedBy: ME }),
      row(TWO, { assigneeId: AYSE, updatedAt: LATER, updatedBy: BORA }),
    ];
    const world = aWorld({ theirs });
    const run = world.changes.changeMany([toAyse(row(ONE)), toAyse(row(TWO))], { here });
    await flush();
    world.many[0]?.answer([stale(ONE), stale(TWO)]);
    await flush();
    expect(world.many).toHaveLength(1);
    expect(kindsOf(await run)).toEqual(['refused', 'unchanged']);
    expect(world.rowOf(TWO)?.assigneeId).toBe(AYSE);
  });

  test('one changed again before it is sent again is left: no third try', async () => {
    const world = aWorld({ theirs: [row(ONE, { title: 'Başka', updatedAt: LATER })] });
    const run = world.changes.changeMany([toAyse(row(ONE))], { here });
    await flush();
    world.many[0]?.answer([stale(ONE)]);
    await flush();
    world.many[1]?.answer([stale(ONE)]);
    expect(kindsOf(await run)).toEqual(['refused']);
    expect(world.many).toHaveLength(2);
  });

  test('what was so already is not this run’s, unless its own answer was lost on the way', async () => {
    const unchanged: Results = [{ itemId: ONE, outcome: 'unchanged', updatedAt: LATER }];
    const first = aWorld();
    const one = first.changes.changeMany([toAyse(row(ONE))], { here });
    await flush();
    first.many[0]?.answer(unchanged);
    expect(kindsOf(await one)).toEqual(['unchanged']);

    const second = aWorld();
    const two = second.changes.changeMany([toAyse(row(ONE))], { here });
    await flush();
    second.refuseMany(LOST);
    await flush();
    second.many[1]?.answer(unchanged);
    expect((await two).get(ONE)).toEqual({ kind: 'changed', updatedAt: LATER });
  });

  test('an edit of one item made while the run is out waits its turn, is guarded by the run’s answer, and stays on the row', async () => {
    const world = aWorld();
    const run = world.changes.changeMany([toAyse(row(ONE)), toAyse(row(TWO))], { here });
    const edit = world.changes.change(ONE, { title: 'Benim' }, { title: 'Benim' }, 'now');
    await flush();
    expect(world.single).toHaveLength(0);
    world.many[0]?.answer([changed(ONE), changed(TWO)]);
    await run;
    await flush();
    expect(world.rowOf(ONE)).toMatchObject({ title: 'Benim', assigneeId: AYSE });
    expect(world.single.map((each) => each.guard)).toEqual([NOW]);
    // The rows are read again only once the edit is answered: a read before it would draw the old title.
    expect(world.reads()).toBe(0);
    world.single[0]?.answer({
      ...recordOf(row(ONE, { title: 'Benim', assigneeId: AYSE, updatedAt: LATER })),
      previousUpdatedBy: null,
    });
    await edit;
    await flush();
    expect(world.reads()).toBe(1);
  });

  test('two runs over the same item go one after the other, the second guarded by the first’s answer', async () => {
    const world = aWorld();
    const first = world.changes.changeMany([toAyse(row(ONE)), toAyse(row(TWO))], { here });
    const second = world.changes.changeMany(
      [
        { from: row(TWO), shown: { priority: 'high' }, request: { priority: 'high' } },
        { from: row(THREE), shown: { priority: 'high' }, request: { priority: 'high' } },
      ],
      { here },
    );
    await flush();
    expect(world.many).toHaveLength(1);
    world.many[0]?.answer([changed(ONE), changed(TWO)]);
    await first;
    await flush();
    expect(world.many[1]?.input.changes.map((each) => each.expectedUpdatedAt)).toEqual([NOW, SEEN]);
    world.many[1]?.answer([changed(TWO, LATER), changed(THREE, LATER)]);
    await second;
    expect(world.rowOf(TWO)).toMatchObject({ assigneeId: AYSE, priority: 'high' });
  });

  test('a finish goes from the deepest up and a reopen from the top down; anything else in the order given', async () => {
    const deep = [row(ONE), row(TWO, { depth: 2 }), row(THREE, { depth: 3 })];
    for (const [state, expected] of [
      ['done', [THREE, TWO, ONE]],
      ['open', [ONE, TWO, THREE]],
    ] as const) {
      const world = aWorld({ rows: deep });
      void world.changes.changeMany(
        [deep[1], deep[0], deep[2]].flatMap((from) =>
          from === undefined ? [] : [{ from, shown: { state }, request: { state } }],
        ),
        { here },
      );
      await flush();
      expect(world.many[0]?.input.changes.map((each) => each.itemId)).toEqual([...expected]);
    }
    const world = aWorld({ rows: deep });
    void world.changes.changeMany(deep.toReversed().map(toAyse), { here });
    await flush();
    expect(world.many[0]?.input.changes.map((each) => each.itemId)).toEqual([THREE, TWO, ONE]);
  });

  test('once the person has left nothing is asked again, read again or moved back for the next one', async () => {
    let isHere = true;
    const world = aWorld({ theirs: [row(ONE, { title: 'Başka', updatedAt: LATER })] });
    const run = world.changes.changeMany([toAyse(row(ONE))], { here: () => isHere });
    await flush();
    isHere = false;
    world.many[0]?.answer([stale(ONE)]);
    await run;
    await flush();
    expect(world.many).toHaveLength(1);
    expect(world.movedBack).toEqual([]);
    expect(world.reads()).toBe(0);
  });
});
