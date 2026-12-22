/**
 * The project's snapshot in the client's cache (D-366, design §6.25): one entry per project, in the items' family so whatever
 * reads the items again reads it too, and one row patched in place when an item's answer arrives, so a view moves that row and
 * no other.
 */
import { describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import {
  notifyManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
  type QueryObserverResult,
} from '@tanstack/react-query';
import type { ProjectSnapshot, SnapshotItem, WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import {
  addLabelToSnapshot,
  answeredRowOf,
  patchSnapshot,
  projectSnapshotKey,
  removeFromSnapshot,
  rowChangesBetween,
  snapshotItemOf,
  snapshotRowOf,
  useSnapshotRow,
} from './project-store';
import { installDom } from '../../testing/dom';

installDom();

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const OTHER_PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b72';
const id = (n: number): string => `0199155c-${(0x9000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;

const row = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id: id(n),
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: id(100),
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: id(200),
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

const answer = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  ...row(n),
  body: 'not in the snapshot',
  bodyFormat: 'plain',
  createdBy: null,
  createdAt: '2026-11-30T08:00:00.000Z',
  projectId: PROJECT,
  typeId: id(100),
  statusId: id(200),
  ...over,
});

const seeded = (): QueryClient => {
  const client = new QueryClient();
  const snapshot: ProjectSnapshot = { projectId: PROJECT, items: [row(1), row(2), row(4)] };
  client.setQueryData(projectSnapshotKey(WORKSPACE, PROJECT), snapshot);
  return client;
};

/** What a test needs to be there. */
const must = <T,>(value: T | undefined): T => {
  if (value === undefined) throw new Error('expected a value');
  return value;
};

const titles = (client: QueryClient): readonly string[] =>
  client
    .getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))
    ?.items.map((item) => item.title) ?? [];

describe('a project’s snapshot in the cache', () => {
  test('its key is in the items’ family, so reading the items again reads it again', () => {
    const key = projectSnapshotKey(WORKSPACE, PROJECT);
    expect(key.slice(0, keys.workItems(WORKSPACE).length)).toEqual([...keys.workItems(WORKSPACE)]);
  });

  test('an item’s answer becomes its row: the compact shape, without the body', () => {
    const made = snapshotItemOf(
      answer(3, { title: 'Yeni', dueOn: '2026-12-01', updatedBy: id(300) }),
    );
    expect(made).toEqual(row(3, { title: 'Yeni', dueOn: '2026-12-01', updatedBy: id(300) }));
    expect(snapshotItemOf(answer(3, { projectId: null, typeId: null, statusId: null }))).toBeNull();
  });

  test('a patch replaces its row in place and leaves every other row the same object', () => {
    const client = seeded();
    const before = client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT));
    patchSnapshot(client, WORKSPACE, PROJECT, row(2, { title: 'İkinci iş', state: 'done' }));
    const after = client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT));
    expect(titles(client)).toEqual(['Item 1', 'İkinci iş', 'Item 4']);
    expect(after?.items[0]).toBe(before?.items[0]);
    expect(after?.items[2]).toBe(before?.items[2]);
  });

  test('a row is found by its id after patches, joins and removals', () => {
    const client = seeded();
    const items = (): readonly SnapshotItem[] =>
      client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))?.items ?? [];
    expect(snapshotRowOf(items(), id(4))?.title).toBe('Item 4');
    patchSnapshot(client, WORKSPACE, PROJECT, row(4, { title: 'Dördüncü' }));
    patchSnapshot(client, WORKSPACE, PROJECT, row(3, { title: 'Üçüncü' }));
    expect(snapshotRowOf(items(), id(4))?.title).toBe('Dördüncü');
    expect(snapshotRowOf(items(), id(3))?.title).toBe('Üçüncü');
    removeFromSnapshot(client, WORKSPACE, PROJECT, id(1));
    expect(snapshotRowOf(items(), id(1))).toBeUndefined();
    expect(snapshotRowOf(items(), id(4))?.title).toBe('Dördüncü');
  });

  test('a row read by its id is told at once; the screen in the same turn, before any timer runs', async () => {
    const client = seeded();
    const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const held = client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT));
    const drawn = must(held?.items[2]);
    const reader = renderHook(() => useSnapshotRow(WORKSPACE, PROJECT, drawn), { wrapper });
    expect(reader.result.current).toBe(drawn);
    const observer = new QueryObserver<ProjectSnapshot>(client, {
      queryKey: projectSnapshotKey(WORKSPACE, PROJECT),
      enabled: false,
    });
    const seen: string[] = [];
    // As React's binding listens: through the cache's batching, which defers to a timer unless told otherwise.
    const unsubscribe = observer.subscribe(
      notifyManager.batchCalls((result: QueryObserverResult<ProjectSnapshot>) => {
        seen.push(snapshotRowOf(result.data?.items ?? [], id(4))?.title ?? '');
      }),
    );
    act(() => {
      patchSnapshot(client, WORKSPACE, PROJECT, row(4, { title: 'Yine' }));
    });
    expect(reader.result.current.title).toBe('Yine');
    // The screen, which moves what the change moves, is told at the end of the change's turn, a microtask after the row's own
    // drawing (React's, queued as the row was told): no timer has run.
    await Promise.resolve();
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual(['Yine']);
    // A row the snapshot no longer holds is drawn as it was given, until the screen lets it go.
    act(() => {
      removeFromSnapshot(client, WORKSPACE, PROJECT, id(4));
      patchSnapshot(client, WORKSPACE, PROJECT, row(2, { title: 'İki' }));
    });
    expect(reader.result.current).toBe(drawn);
    unsubscribe();
    reader.unmount();
  });

  test('what one patch replaced in place is told beside the items it made, and nothing older', () => {
    const client = seeded();
    const items = (): readonly SnapshotItem[] =>
      client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))?.items ?? [];
    const first = items();
    expect(rowChangesBetween(first, first)).toEqual([]);
    patchSnapshot(client, WORKSPACE, PROJECT, row(2, { state: 'done' }));
    const second = items();
    expect(rowChangesBetween(first, second)).toEqual([
      { was: must(first[1]), now: row(2, { state: 'done' }) },
    ]);
    patchSnapshot(client, WORKSPACE, PROJECT, row(4, { title: 'Dört' }));
    // Two patches apart, or a row added: not known, and the reader walks the items.
    expect(rowChangesBetween(first, items())).toBeUndefined();
    expect(rowChangesBetween(second, items())?.map((each) => each.now.title)).toEqual(['Dört']);
    patchSnapshot(client, WORKSPACE, PROJECT, row(3));
    expect(rowChangesBetween(second, items())).toBeUndefined();
  });

  test('a row not there joins in the order items were made; one moved out, or deleted, leaves', () => {
    const client = seeded();
    patchSnapshot(client, WORKSPACE, PROJECT, row(3, { title: 'Üçüncü' }));
    expect(titles(client)).toEqual(['Item 1', 'Item 2', 'Üçüncü', 'Item 4']);
    removeFromSnapshot(client, WORKSPACE, PROJECT, id(2));
    expect(titles(client)).toEqual(['Item 1', 'Üçüncü', 'Item 4']);
  });

  test('a patch reaches only its own project’s snapshot, and none that was never read', () => {
    const client = seeded();
    patchSnapshot(client, WORKSPACE, OTHER_PROJECT, row(9));
    expect(titles(client)).toEqual(['Item 1', 'Item 2', 'Item 4']);
    expect(client.getQueryData(projectSnapshotKey(WORKSPACE, OTHER_PROJECT))).toBeUndefined();
  });
});

describe('a label made, in the held snapshot (D-439)', () => {
  const acil = { id: id(500), name: 'Acil', tone: 'red' } as const;
  const izmir = { id: id(501), name: 'İzmir', tone: 'teal' } as const;
  const labelsOf = (client: QueryClient): readonly string[] =>
    client
      .getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT))
      ?.labels?.map((label) => label.name) ?? [];

  test('goes last, so every place an item counts stays; made again, it is there once', () => {
    const client = seeded();
    addLabelToSnapshot(client, WORKSPACE, PROJECT, acil);
    addLabelToSnapshot(client, WORKSPACE, PROJECT, izmir);
    addLabelToSnapshot(client, WORKSPACE, PROJECT, acil);
    expect(labelsOf(client)).toEqual(['Acil', 'İzmir']);
    expect(titles(client)).toEqual(['Item 1', 'Item 2', 'Item 4']);
  });

  test('a read of the snapshot under way is cancelled, so its older answer cannot take the label back out', async () => {
    const client = seeded();
    const key = projectSnapshotKey(WORKSPACE, PROJECT);
    let answerOld: (snapshot: ProjectSnapshot) => void = () => undefined;
    const reading = client
      .query({
        queryKey: key,
        queryFn: () =>
          new Promise<ProjectSnapshot>((resolve) => {
            answerOld = resolve;
          }),
        staleTime: 0,
      })
      .catch(() => undefined);
    addLabelToSnapshot(client, WORKSPACE, PROJECT, izmir);
    answerOld({ projectId: PROJECT, items: [row(1)], labels: [] });
    await reading;
    expect(labelsOf(client)).toEqual(['İzmir']);
  });

  test('nothing is held for a project never read', () => {
    const client = seeded();
    addLabelToSnapshot(client, WORKSPACE, OTHER_PROJECT, acil);
    expect(client.getQueryData(projectSnapshotKey(WORKSPACE, OTHER_PROJECT))).toBeUndefined();
  });
});

describe('an answer’s field values, as its row holds them (D-457)', () => {
  const stage = id(600);
  const amount = id(601);
  const [kurumsal, kobi] = [id(610), id(611)];
  const fielded = (values?: SnapshotItem['values']): QueryClient => {
    const client = new QueryClient();
    const snapshot: ProjectSnapshot = {
      projectId: PROJECT,
      items: [row(1, values === undefined ? {} : { values })],
      fields: [
        {
          id: stage,
          name: 'Segment',
          kind: 'select',
          options: [
            { id: kurumsal, name: 'Kurumsal', tone: 'blue' },
            { id: kobi, name: 'KOBİ', tone: 'green' },
          ],
        },
        {
          id: amount,
          name: 'Bedel',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 0 },
        },
      ],
    };
    client.setQueryData(projectSnapshotKey(WORKSPACE, PROJECT), snapshot);
    return client;
  };

  test('an answer that says them is read into places: an option by its place, a number as it is', () => {
    const client = fielded();
    const { row: made, unknownRefs } = answeredRowOf(client, WORKSPACE, PROJECT, {
      ...answer(1),
      fieldValues: { [stage]: kobi, [amount]: 412_500 },
    });
    expect(made?.values).toEqual({ '0': 1, '1': 412_500 });
    expect(unknownRefs).toBe(false);
  });

  test('an answer that does not say them keeps the row’s, so a title saved never takes them off', () => {
    const client = fielded({ '0': 0, '1': 96_000 });
    expect(answeredRowOf(client, WORKSPACE, PROJECT, answer(1)).row?.values).toEqual({
      '0': 0,
      '1': 96_000,
    });
  });

  test('an answer that holds none leaves the row with none', () => {
    const client = fielded({ '1': 96_000 });
    const made = answeredRowOf(client, WORKSPACE, PROJECT, { ...answer(1), fieldValues: {} });
    expect(made.row).not.toHaveProperty('values');
  });

  test('a field or an option made since the snapshot was read keeps the row’s and asks for it again', () => {
    const client = fielded({ '1': 96_000 });
    const made = answeredRowOf(client, WORKSPACE, PROJECT, {
      ...answer(1),
      fieldValues: { [stage]: id(699) },
    });
    expect(made.row?.values).toEqual({ '1': 96_000 });
    expect(made.unknownRefs).toBe(true);
  });
});
