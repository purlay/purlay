/**
 * A change shown at once and settled by the server's answer (D-366, design §6.25): the row in the project's snapshot changes
 * in the same turn as the click, the answer replaces it, a refusal or a network failure puts it back as it was and says so, two
 * quick changes to one item are sent one after the other and end as the last answer, and a field the person did not touch that
 * the answer changed is named, since somebody else's write landed between.
 */
import { describe, expect, test } from 'bun:test';
import { QueryClient, QueryObserver, notifyManager } from '@tanstack/react-query';
import type {
  ChangedWorkItem,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
  WorkItem,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import { optimisticChanges, type ChangeOutcome } from './optimistic-change';
import { projectSnapshotKey } from './project-store';

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const ITEM = '0199155c-9001-7b7f-8c11-2a4d3f9e1b70';
const OTHER = '0199155c-9002-7b7f-8c11-2a4d3f9e1b70';
const TO_DO = '0199155c-9200-7b7f-8c11-2a4d3f9e1b70';
const DONE = '0199155c-9201-7b7f-8c11-2a4d3f9e1b70';
const AYSE = '0199155c-9300-7b7f-8c11-2a4d3f9e1b70';

const row = (id: string, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id,
  rank: 'V',
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: '0199155c-9100-7b7f-8c11-2a4d3f9e1b70',
  title: 'İş 1',
  state: 'open',
  statusId: TO_DO,
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  ...over,
});

/** The server's answer for a row: the item as the routes give it. */
const answerOf = (
  snapshotRow: SnapshotItem,
  over: Partial<ChangedWorkItem> = {},
): ChangedWorkItem => ({
  ...snapshotRow,
  body: '',
  bodyFormat: 'plain',
  createdBy: null,
  createdAt: '2026-11-30T08:00:00.000Z',
  projectId: PROJECT,
  updatedAt: '2026-11-30T10:00:00.000Z',
  previousUpdatedBy: null,
  ...over,
});

/** A send the test answers by hand, one request at a time, in the order they were made. */
const aServer = (): {
  readonly send: (itemId: string, request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>;
  readonly asked: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
  readonly answer: (item: ChangedWorkItem) => void;
  readonly refuse: (failure: unknown) => void;
} => {
  const asked: { itemId: string; request: UpdateWorkItemRequest }[] = [];
  const waiting: {
    resolve: (item: ChangedWorkItem) => void;
    reject: (failure: unknown) => void;
  }[] = [];
  return {
    send: (itemId, request): Promise<ChangedWorkItem> => {
      asked.push({ itemId, request });
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    asked,
    answer: (item): void => {
      waiting.shift()?.resolve(item);
    },
    refuse: (failure): void => {
      waiting.shift()?.reject(failure);
    },
  };
};

const aWorld = (
  read: (itemId: string) => Promise<WorkItem> = () => Promise.reject(new Error('not read')),
): {
  client: QueryClient;
  server: ReturnType<typeof aServer>;
  movedBack: string[];
  changes: ReturnType<typeof optimisticChanges>;
  rowOf: (id: string) => SnapshotItem | undefined;
} => {
  const client = new QueryClient();
  const snapshot: ProjectSnapshot = {
    projectId: PROJECT,
    items: [row(ITEM), row(OTHER, { title: 'İş 2' })],
  };
  client.setQueryData(projectSnapshotKey(WORKSPACE, PROJECT), snapshot);
  const server = aServer();
  const movedBack: string[] = [];
  const changes = optimisticChanges({
    client,
    workspaceId: WORKSPACE,
    projectId: PROJECT,
    api: {
      updateWorkItem: (_workspace, itemId, request) => server.send(itemId, request),
      changeWorkItems: (): Promise<never> => Promise.reject(new Error('one item is not many')),
    },
    read,
    readAll: () => Promise.reject(new Error('not read')),
    onMoveBack: (itemId) => movedBack.push(itemId),
  });
  const rowOf = (id: string): SnapshotItem | undefined =>
    client
      .getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))
      ?.items.find((item) => item.id === id);
  return { client, server, movedBack, changes, rowOf };
};

/** Lets the promises that settled run their continuations. */
const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

describe('a change shown at once', () => {
  test('the row changes in the same turn as the click, before anything is answered, and the answer replaces it', async () => {
    const { server, changes, rowOf } = aWorld();
    const settled = changes.change(ITEM, { statusId: DONE, state: 'done' }, { status: DONE });
    expect(rowOf(ITEM)).toMatchObject({ statusId: DONE, state: 'done' });
    expect(server.asked).toEqual([{ itemId: ITEM, request: { status: DONE } }]);
    const answered = answerOf(
      row(ITEM, { statusId: DONE, state: 'done', completedAt: '2026-11-30T10:00:00.000Z' }),
    );
    // Who changed it before is said only when something the person did not send changed: here nothing did.
    server.answer({ ...answered, previousUpdatedBy: AYSE });
    const outcome = await settled;
    expect(outcome).toEqual({
      kind: 'settled',
      item: { ...answered, previousUpdatedBy: AYSE },
      changedElsewhere: [],
      changedBy: null,
    });
    expect(rowOf(ITEM)).toMatchObject({
      completedAt: '2026-11-30T10:00:00.000Z',
      updatedAt: answered.updatedAt,
    });
    expect(rowOf(OTHER)?.title).toBe('İş 2');
  });

  test('a refusal of the gate, a 403 and a network failure each put the row back as it was and move it back', async () => {
    for (const failure of [
      new ApiError(409, 'STAGE_HAS_OPEN_ITEMS', 'open'),
      new ApiError(403, 'FORBIDDEN', 'not yours'),
      new ApiError(0, 'NETWORK', 'The request did not reach the server.'),
    ]) {
      const { server, changes, rowOf, movedBack } = aWorld();
      const settled = changes.change(ITEM, { statusId: DONE, state: 'done' }, { status: DONE });
      expect(rowOf(ITEM)?.state).toBe('done');
      server.refuse(failure);
      const outcome: ChangeOutcome = await settled;
      expect(outcome).toEqual({ kind: 'refused', failure, restored: row(ITEM) });
      expect(rowOf(ITEM)).toEqual(row(ITEM));
      expect(movedBack).toEqual([ITEM]);
    }
  });

  test('two quick changes to one item are sent one after the other, the second showing all along, and end as the last answer', async () => {
    const { server, changes, rowOf } = aWorld();
    const first = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' });
    const second = changes.change(ITEM, { assigneeId: AYSE }, { assigneeId: AYSE });
    expect(rowOf(ITEM)).toMatchObject({ title: 'Bir', assigneeId: AYSE });
    // The second waits for the first's answer.
    expect(server.asked).toHaveLength(1);
    server.answer(answerOf(row(ITEM, { title: 'Bir' })));
    await flush();
    // The first answer does not take the second's change off the row while it is in flight.
    expect(rowOf(ITEM)).toMatchObject({ title: 'Bir', assigneeId: AYSE });
    expect(server.asked).toHaveLength(2);
    server.answer(
      answerOf(row(ITEM, { title: 'Bir', assigneeId: AYSE }), {
        updatedAt: '2026-11-30T11:00:00.000Z',
      }),
    );
    await Promise.all([first, second]);
    expect(rowOf(ITEM)).toMatchObject({
      title: 'Bir',
      assigneeId: AYSE,
      updatedAt: '2026-11-30T11:00:00.000Z',
    });
  });

  test('the first of two refused, the second still shows; its own answer settles it', async () => {
    const { server, changes, rowOf } = aWorld();
    const first = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' });
    const second = changes.change(ITEM, { assigneeId: AYSE }, { assigneeId: AYSE });
    server.refuse(new ApiError(403, 'FORBIDDEN', 'no'));
    await flush();
    expect(rowOf(ITEM)).toMatchObject({ title: 'İş 1', assigneeId: AYSE });
    server.answer(answerOf(row(ITEM, { assigneeId: AYSE })));
    expect((await first).kind).toBe('refused');
    expect((await second).kind).toBe('settled');
    expect(rowOf(ITEM)).toMatchObject({ title: 'İş 1', assigneeId: AYSE });
  });

  test('an answer that changed a field the person did not touch names it, and who wrote between', async () => {
    const { server, changes, rowOf } = aWorld();
    const settled = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' });
    server.answer(
      answerOf(row(ITEM, { title: 'Bir', assigneeId: AYSE, dueOn: '2026-12-24' }), {
        previousUpdatedBy: AYSE,
      }),
    );
    expect((await settled).kind === 'settled' && (await settled)).toMatchObject({
      changedElsewhere: ['assigneeId', 'dueOn'],
      changedBy: AYSE,
    });
    expect(rowOf(ITEM)).toMatchObject({ assigneeId: AYSE, dueOn: '2026-12-24' });
  });

  test('an answer that puts the item in another project, or none, takes its row out of this one', async () => {
    const { server, changes, rowOf } = aWorld();
    const settled = changes.change(ITEM, {}, { projectId: null });
    server.answer(answerOf(row(ITEM), { projectId: null, typeId: null, statusId: null }));
    await settled;
    expect(rowOf(ITEM)).toBeUndefined();
  });
});

describe('a change guarded against a write it did not see', () => {
  const STALE = new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
  const theirs = answerOf(row(ITEM, { title: 'Ayşe’s title', dueOn: '2026-11-20' }), {
    updatedAt: '2026-11-30T09:30:00.000Z',
    updatedBy: AYSE,
  });

  test('is sent with the updatedAt the person saw', async () => {
    const { server, changes } = aWorld();
    const settled = changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, 'now');
    expect(server.asked).toEqual([
      { itemId: ITEM, request: { title: 'Mine', expectedUpdatedAt: '2026-11-30T09:00:00.000Z' } },
    ]);
    server.answer(answerOf(row(ITEM, { title: 'Mine' })));
    expect((await settled).kind).toBe('settled');
  });

  test('refused as stale, it reads the item and shows their values, not the person’s', async () => {
    const reads: string[] = [];
    const { server, changes, rowOf, movedBack } = aWorld((itemId) => {
      reads.push(itemId);
      return Promise.resolve(theirs);
    });
    const settled = changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, 'now');
    expect(rowOf(ITEM)?.title).toBe('Mine');
    server.refuse(STALE);
    const outcome = await settled;
    expect(reads).toEqual([ITEM]);
    expect(outcome).toEqual({
      kind: 'conflict',
      shown: row(ITEM),
      current: { ...row(ITEM), ...theirsRow(theirs) },
    });
    expect(rowOf(ITEM)).toMatchObject({
      title: 'Ayşe’s title',
      dueOn: '2026-11-20',
      updatedAt: '2026-11-30T09:30:00.000Z',
    });
    expect(movedBack).toEqual([]);
    // Use mine: the same change again, now against the item as it is.
    void changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, 'now');
    expect(server.asked.at(-1)?.request).toEqual({
      title: 'Mine',
      expectedUpdatedAt: '2026-11-30T09:30:00.000Z',
    });
  });

  test('the end is heard before the row is drawn, so what is said under the row is drawn with it, not a frame later', async () => {
    const { client, server, changes } = aWorld(() => Promise.resolve(theirs));
    const order: string[] = [];
    const leave = new QueryObserver<ProjectSnapshot>(client, {
      queryKey: projectSnapshotKey(WORKSPACE, PROJECT),
      staleTime: Infinity,
    }).subscribe(
      // Told as `useQuery` tells a component.
      notifyManager.batchCalls(({ data }) => {
        order.push(`drawn: ${data?.items[0]?.title ?? ''}`);
      }),
    );
    for (const [answer, end] of [
      [
        (): void => {
          server.refuse(STALE);
        },
        'conflict',
      ],
      [
        (): void => {
          server.answer(theirs);
        },
        'settled',
      ],
    ] as const) {
      const change = changes
        .change(ITEM, { title: 'Mine' }, { title: 'Mine' }, 'now')
        .then(({ kind }) => order.push(kind));
      await flush();
      order.length = 0;
      answer();
      await change;
      await flush();
      expect(order).toEqual([end, 'drawn: Ayşe’s title']);
    }
    leave();
  });

  test('a second quick change is sent against the first one’s answer, not the stale time', async () => {
    const { server, changes } = aWorld();
    const first = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' }, 'now');
    const second = changes.change(ITEM, { dueOn: '2026-12-01' }, { dueOn: '2026-12-01' }, 'now');
    server.answer(answerOf(row(ITEM, { title: 'Bir' }), { updatedAt: '2026-11-30T10:00:00.000Z' }));
    await flush();
    expect(server.asked[1]?.request).toEqual({
      dueOn: '2026-12-01',
      expectedUpdatedAt: '2026-11-30T10:00:00.000Z',
    });
    server.answer(answerOf(row(ITEM, { title: 'Bir', dueOn: '2026-12-01' })));
    expect((await first).kind).toBe('settled');
    expect((await second).kind).toBe('settled');
  });

  test('when the item cannot be read after the refusal, the change is refused and put back', async () => {
    const { server, changes, rowOf } = aWorld();
    const settled = changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, 'now');
    server.refuse(STALE);
    const outcome = await settled;
    expect(outcome.kind).toBe('refused');
    expect(rowOf(ITEM)?.title).toBe('İş 1');
  });

  describe('against the row the person saw when they began (an editor or a menu opened)', () => {
    /** The live channel lands somebody's write in the snapshot while the editor is open. */
    const landLive = (client: QueryClient): void => {
      client.setQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT), (was) =>
        was === undefined
          ? was
          : {
              ...was,
              items: was.items.map((each) =>
                each.id === ITEM ? { ...each, ...theirsRow(theirs) } : each,
              ),
            },
      );
    };

    test('is sent with the time of that row, not of the snapshot as it is when the change leaves', () => {
      const { server, changes, client } = aWorld();
      const seen = row(ITEM);
      landLive(client);
      void changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, { seen });
      expect(server.asked).toEqual([
        { itemId: ITEM, request: { title: 'Mine', expectedUpdatedAt: seen.updatedAt } },
      ]);
    });

    test('refused as stale, the conflict names the row the person saw as the one they changed', async () => {
      const { server, changes, client } = aWorld(() => Promise.resolve(theirs));
      const seen = row(ITEM);
      landLive(client);
      const settled = changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, { seen });
      server.refuse(STALE);
      const outcome = await settled;
      expect(outcome).toEqual({
        kind: 'conflict',
        shown: seen,
        current: { ...row(ITEM), ...theirsRow(theirs) },
      });
    });

    test('follows the person’s own write made while the editor was open', async () => {
      const { server, changes } = aWorld();
      const seen = row(ITEM);
      const own = changes.change(ITEM, { dueOn: '2026-12-01' }, { dueOn: '2026-12-01' }, 'now');
      server.answer(
        answerOf(row(ITEM, { dueOn: '2026-12-01' }), { updatedAt: '2026-11-30T10:00:00.000Z' }),
      );
      await own;
      void changes.change(ITEM, { title: 'Mine' }, { title: 'Mine' }, { seen });
      expect(server.asked.at(-1)?.request).toEqual({
        title: 'Mine',
        expectedUpdatedAt: '2026-11-30T10:00:00.000Z',
      });
    });
  });
});

describe('Try again, which reads the item first (spec §7.8)', () => {
  const ME = '0199155c-9301-7b7f-8c11-2a4d3f9e1b70';

  test('an item that already holds the change is saved as it is: nothing is sent twice', async () => {
    // The first send was taken and its answer lost on the way.
    const taken = answerOf(row(ITEM, { priority: 'low' }), {
      updatedAt: '2026-11-30T09:10:00.000Z',
      updatedBy: ME,
    });
    const { server, changes, rowOf, movedBack } = aWorld(() => Promise.resolve(taken));
    const outcome = await changes.change(
      ITEM,
      { priority: 'low' },
      { priority: 'low' },
      { seen: row(ITEM) },
      { reread: true },
    );
    expect(server.asked).toEqual([]);
    expect(outcome).toEqual({
      kind: 'settled',
      item: { ...taken, previousUpdatedBy: ME },
      changedElsewhere: [],
      changedBy: null,
      found: true,
    });
    expect(rowOf(ITEM)).toMatchObject({ priority: 'low', updatedAt: '2026-11-30T09:10:00.000Z' });
    expect(movedBack).toEqual([]);
  });

  test('an item that does not hold it yet is sent, guarded as the first send was', async () => {
    const { server, changes } = aWorld(() => Promise.resolve(answerOf(row(ITEM))));
    const settled = changes.change(
      ITEM,
      { priority: 'low' },
      { priority: 'low' },
      { seen: row(ITEM) },
      { reread: true },
    );
    await flush();
    expect(server.asked).toEqual([
      {
        itemId: ITEM,
        request: { priority: 'low', expectedUpdatedAt: '2026-11-30T09:00:00.000Z' },
      },
    ]);
    server.answer(answerOf(row(ITEM, { priority: 'low' })));
    expect((await settled).kind).toBe('settled');
  });

  test('a read the connection fails again is refused as the send was, its row put back', async () => {
    const offline = new ApiError(0, 'NETWORK', 'The request did not reach the server.');
    const { server, changes, rowOf } = aWorld(() => Promise.reject(offline));
    const settled = changes.change(
      ITEM,
      { priority: 'low' },
      { priority: 'low' },
      { seen: row(ITEM) },
      { reread: true },
    );
    expect(rowOf(ITEM)?.priority).toBe('low');
    const outcome = await settled;
    expect(outcome).toEqual({ kind: 'refused', failure: offline, restored: row(ITEM) });
    expect(server.asked).toEqual([]);
    expect(rowOf(ITEM)?.priority).toBe('none');
  });
});

/** The snapshot fields of an item as the routes give it. */
const theirsRow = (item: ChangedWorkItem): Partial<SnapshotItem> => ({
  title: item.title,
  dueOn: item.dueOn,
  updatedAt: item.updatedAt,
  updatedBy: item.updatedBy,
});

describe('a refused change of a row the snapshot does not hold', () => {
  test('of an item the snapshot never held, the refusal says so with a row of its id and nothing to draw', async () => {
    const { server, changes, movedBack, client } = aWorld();
    const stranger = '0199155c-9009-7b7f-8c11-2a4d3f9e1b70';
    const settled = changes.change(stranger, { title: 'Yeni' }, { title: 'Yeni' });
    server.refuse(new ApiError(403, 'FORBIDDEN', 'not yours'));
    const outcome = await settled;
    expect(outcome.kind).toBe('refused');
    if (outcome.kind !== 'refused') return;
    expect(outcome.restored).toMatchObject({
      id: stranger,
      title: '',
      statusId: '',
      updatedAt: '',
    });
    expect(movedBack).toEqual([stranger]);
    expect(
      client
        .getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))
        ?.items.some((item) => item.id === stranger),
    ).toBe(false);
  });

  test('of a row that left the snapshot while the change was on its way, the row as it was is what is put back', async () => {
    const { server, changes, client } = aWorld();
    const settled = changes.change(ITEM, { title: 'Değişti' }, { title: 'Değişti' });
    client.setQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT), (was) =>
      was === undefined ? was : { ...was, items: was.items.filter((item) => item.id !== ITEM) },
    );
    server.refuse(new ApiError(409, 'STAGE_HAS_OPEN_ITEMS', 'open'));
    const outcome = await settled;
    expect(outcome).toMatchObject({ kind: 'refused', restored: row(ITEM) });
  });
});

describe('the labels a row wears (D-439)', () => {
  const URGENT = '0199155c-9400-7b7f-8c11-2a4d3f9e1b70';
  const LATER = '0199155c-9401-7b7f-8c11-2a4d3f9e1b70';
  const MADE_SINCE = '0199155c-9402-7b7f-8c11-2a4d3f9e1b70';
  /** A world whose snapshot holds two labels, the item wearing the first. */
  const labelledWorld = (): ReturnType<typeof aWorld> => {
    const world = aWorld();
    world.client.setQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT), {
      projectId: PROJECT,
      items: [row(ITEM, { labelRefs: [0] }), row(OTHER, { title: 'İş 2' })],
      labels: [
        { id: URGENT, name: 'Acil', tone: 'red' },
        { id: LATER, name: 'Sonra', tone: 'neutral' },
      ],
    });
    return world;
  };

  test('a labels save with no change of anybody else’s names nothing, and the row wears the answer’s labels', async () => {
    const { server, changes, rowOf } = labelledWorld();
    const settled = changes.change(
      ITEM,
      { labelRefs: [1, 0] },
      { labelIds: [LATER, URGENT] },
      'now',
    );
    expect(rowOf(ITEM)?.labelRefs).toEqual([1, 0]);
    server.answer(answerOf(row(ITEM), { labelIds: [LATER, URGENT] }));
    const outcome = await settled;
    expect(outcome.kind === 'settled' ? outcome.changedElsewhere : null).toEqual([]);
    expect(rowOf(ITEM)?.labelRefs).toEqual([1, 0]);
  });

  test('a title saved on a labelled row keeps its labels and names nothing', async () => {
    const { server, changes, rowOf } = labelledWorld();
    const settled = changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    server.answer(answerOf(row(ITEM, { title: 'Yeni' }), { labelIds: [URGENT] }));
    const outcome = await settled;
    expect(outcome.kind === 'settled' ? outcome.changedElsewhere : null).toEqual([]);
    expect(rowOf(ITEM)?.labelRefs).toEqual([0]);
  });

  test('labels somebody else changed between are named, and the row wears theirs', async () => {
    const { server, changes, rowOf } = labelledWorld();
    const settled = changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    server.answer(
      answerOf(row(ITEM, { title: 'Yeni' }), { labelIds: [LATER], previousUpdatedBy: AYSE }),
    );
    const outcome = await settled;
    expect(outcome).toMatchObject({
      kind: 'settled',
      changedElsewhere: ['labelRefs'],
      changedBy: AYSE,
    });
    expect(rowOf(ITEM)?.labelRefs).toEqual([1]);
  });

  test('labels taken off leave the row wearing none, sent as no list at all', async () => {
    const { server, changes, rowOf } = labelledWorld();
    const settled = changes.change(ITEM, { labelRefs: [] }, { labelIds: [] });
    server.answer(answerOf(row(ITEM), { labelIds: [] }));
    expect((await settled).kind).toBe('settled');
    expect(rowOf(ITEM)).not.toHaveProperty('labelRefs');
  });

  test('an answer that does not say its labels leaves the row’s as they were', async () => {
    const { server, changes, rowOf } = labelledWorld();
    const settled = changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    server.answer(answerOf(row(ITEM, { title: 'Yeni' })));
    const outcome = await settled;
    expect(outcome.kind === 'settled' ? outcome.changedElsewhere : null).toEqual([]);
    expect(rowOf(ITEM)?.labelRefs).toEqual([0]);
  });

  test('an answer wearing a label made since the snapshot was read keeps the row and reads the snapshot again', async () => {
    const { client, server, changes, rowOf } = labelledWorld();
    const settled = changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    server.answer(answerOf(row(ITEM, { title: 'Yeni' }), { labelIds: [MADE_SINCE] }));
    expect((await settled).kind).toBe('settled');
    expect(rowOf(ITEM)?.labelRefs).toEqual([0]);
    expect(client.getQueryState(projectSnapshotKey(WORKSPACE, PROJECT))?.isInvalidated).toBe(true);
  });
});

describe('the values a row holds in its project’s fields (D-457)', () => {
  const SEGMENT = '0199155c-9500-7b7f-8c11-2a4d3f9e1b70';
  const AMOUNT = '0199155c-9501-7b7f-8c11-2a4d3f9e1b70';
  const [KURUMSAL, KOBI] = [
    '0199155c-9510-7b7f-8c11-2a4d3f9e1b70',
    '0199155c-9511-7b7f-8c11-2a4d3f9e1b70',
  ];
  /** A world whose snapshot holds a select and a number, the item holding a value in each. */
  const fieldedWorld = (): ReturnType<typeof aWorld> => {
    const world = aWorld();
    world.client.setQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT), {
      projectId: PROJECT,
      items: [row(ITEM, { values: { '0': 0, '1': 96_000 } }), row(OTHER, { title: 'İş 2' })],
      fields: [
        {
          id: SEGMENT,
          name: 'Segment',
          kind: 'select',
          options: [
            { id: KURUMSAL, name: 'Kurumsal', tone: 'blue' },
            { id: KOBI, name: 'KOBİ', tone: 'green' },
          ],
        },
        {
          id: AMOUNT,
          name: 'Bedel',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 0 },
        },
      ],
    });
    return world;
  };

  test('a value shown sets its own field alone, and the answer’s values are the row’s', async () => {
    const { server, changes, rowOf } = fieldedWorld();
    const settled = changes.change(
      ITEM,
      { values: { '1': 412_500 } },
      { fieldValues: { [AMOUNT]: 412_500 } },
    );
    expect(rowOf(ITEM)?.values).toEqual({ '0': 0, '1': 412_500 });
    server.answer(answerOf(row(ITEM), { fieldValues: { [SEGMENT]: KURUMSAL, [AMOUNT]: 412_500 } }));
    const outcome = await settled;
    expect(outcome.kind === 'settled' ? outcome.changedElsewhere : null).toEqual([]);
    expect(rowOf(ITEM)?.values).toEqual({ '0': 0, '1': 412_500 });
  });

  test('a value cleared leaves the field’s key out of the row, and a refusal puts that field alone back', async () => {
    const { server, changes, rowOf } = fieldedWorld();
    const first = changes.change(
      ITEM,
      { values: { '1': null } },
      { fieldValues: { [AMOUNT]: null } },
    );
    const second = changes.change(
      ITEM,
      { values: { '0': 1 } },
      { fieldValues: { [SEGMENT]: KOBI } },
    );
    expect(rowOf(ITEM)?.values).toEqual({ '0': 1 });
    server.refuse(new ApiError(403, 'FORBIDDEN', 'no'));
    await flush();
    // The clear is taken off; the select still in flight keeps showing.
    expect(rowOf(ITEM)?.values).toEqual({ '0': 1, '1': 96_000 });
    server.answer(answerOf(row(ITEM), { fieldValues: { [SEGMENT]: KOBI, [AMOUNT]: 96_000 } }));
    expect((await first).kind).toBe('refused');
    expect((await second).kind).toBe('settled');
    expect(rowOf(ITEM)?.values).toEqual({ '0': 1, '1': 96_000 });
  });

  test('another field somebody else changed between is named by its place, and the row holds their value', async () => {
    const { server, changes, rowOf } = fieldedWorld();
    const settled = changes.change(
      ITEM,
      { values: { '1': 412_500 } },
      { fieldValues: { [AMOUNT]: 412_500 } },
    );
    server.answer(
      answerOf(row(ITEM), {
        fieldValues: { [SEGMENT]: KOBI, [AMOUNT]: 412_500 },
        previousUpdatedBy: AYSE,
      }),
    );
    expect((await settled).kind === 'settled' && (await settled)).toMatchObject({
      changedElsewhere: ['values.0'],
      changedBy: AYSE,
    });
    expect(rowOf(ITEM)?.values).toEqual({ '0': 1, '1': 412_500 });
  });

  test('a title saved keeps every value of the row', async () => {
    const { server, changes, rowOf } = fieldedWorld();
    const settled = changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    server.answer(answerOf(row(ITEM, { title: 'Yeni' })));
    expect((await settled).kind).toBe('settled');
    expect(rowOf(ITEM)?.values).toEqual({ '0': 0, '1': 96_000 });
  });
});

describe('a guarded write shown by nothing before its answer (#1992)', () => {
  const T0 = '2026-11-30T09:00:00.000Z';
  const T1 = '2026-11-30T10:00:00.000Z';
  const T2 = '2026-11-30T11:00:00.000Z';
  const note = { body: 'not' };

  test('waits for a change in flight, goes against its answer, and keeps a later change shown', async () => {
    const { server, changes, rowOf } = aWorld();
    const first = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' }, 'now');
    const written = changes.write(ITEM, T0, note);
    const last = changes.change(ITEM, { assigneeId: AYSE }, { assigneeId: AYSE }, 'now');
    expect(server.asked).toHaveLength(1);
    server.answer(answerOf(row(ITEM, { title: 'Bir' }), { updatedAt: T1 }));
    await flush();
    expect(server.asked[1]?.request.expectedUpdatedAt).toBe(T1);
    server.answer(answerOf(row(ITEM, { title: 'Bir' }), { updatedAt: T2 }));
    expect((await written).updatedAt).toBe(T2);
    // The write's answer is laid under the change still in flight, which then goes against it.
    expect(rowOf(ITEM)).toMatchObject({ assigneeId: AYSE, updatedAt: T2 });
    await flush();
    expect(server.asked[2]?.request.expectedUpdatedAt).toBe(T2);
    server.answer(answerOf(row(ITEM, { title: 'Bir', assigneeId: AYSE })));
    await Promise.all([first, last]);
  });

  test('refused, it rejects as the server said, records nothing and lets the next go', async () => {
    const { server, changes } = aWorld();
    const stale = new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
    const written = changes.write(ITEM, T0, note);
    const next = changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' }, 'now');
    server.refuse(stale);
    expect(await written.catch((failure: unknown) => failure)).toBe(stale);
    await flush();
    expect(server.asked[1]?.request.expectedUpdatedAt).toBe(T0);
    server.answer(answerOf(row(ITEM, { title: 'Bir' })));
    await next;
  });

  test('of an item in no project it leaves every snapshot as it is, and is still carried on', async () => {
    const { server, changes, rowOf } = aWorld();
    const written = changes.write(ITEM, T0, note);
    server.answer(answerOf(row(ITEM), { projectId: null, updatedAt: T1 }));
    await written;
    expect(rowOf(ITEM)).toEqual(row(ITEM));
    const again = changes.write(ITEM, T0, note);
    expect(server.asked[1]?.request.expectedUpdatedAt).toBe(T1);
    server.answer(answerOf(row(ITEM), { projectId: null, updatedAt: T2 }));
    await again;
  });
});
