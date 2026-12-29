/**
 * A project told of as changed while the person saves (D-514): a read that began before a save was answered carries the items
 * as they were, and a save lets go of the read on its way. Either way the items are read once more when the last save under
 * way ends, so the save stays on the screen and the news is not lost.
 */
import { describe, expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type { ChangedWorkItem, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import { projectChanged } from '../../data/project-cache';
import { optimisticChanges } from './optimistic-change';
import { addLabelToSnapshot, projectSnapshotKey } from './project-store';

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const ITEM = '0199155c-9001-7b7f-8c11-2a4d3f9e1b70';
const OTHER = '0199155c-9002-7b7f-8c11-2a4d3f9e1b70';

const row = (id: string, title: string): SnapshotItem => ({
  id,
  rank: 'V',
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: '0199155c-9100-7b7f-8c11-2a4d3f9e1b70',
  title,
  state: 'open',
  statusId: '0199155c-9200-7b7f-8c11-2a4d3f9e1b70',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
});

const answerOf = (item: SnapshotItem): ChangedWorkItem => ({
  ...item,
  body: '',
  bodyFormat: 'plain',
  createdBy: null,
  createdAt: '2026-11-30T08:00:00.000Z',
  projectId: PROJECT,
  updatedAt: '2026-11-30T10:00:00.000Z',
  previousUpdatedBy: null,
});

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

interface Screen {
  readonly client: QueryClient;
  readonly changes: ReturnType<typeof optimisticChanges>;
  readonly titles: Map<string, string>;
  readonly reads: () => number;
  readonly told: () => void;
  readonly answerReads: () => Promise<void>;
  readonly saved: (title: string) => Promise<void>;
  readonly title: (id: string) => string | undefined;
  readonly stop: () => void;
}

/** A screen watching a project's items over a server whose reads answer when the test says, with what it held as each began. */
const aScreen = (): Screen => {
  const client = new QueryClient();
  const key = projectSnapshotKey(WORKSPACE, PROJECT);
  const titles = new Map([
    [ITEM, 'İş 1'],
    [OTHER, 'İş 2'],
  ]);
  const held = (): ProjectSnapshot => ({
    projectId: PROJECT,
    items: [...titles].map(([id, title]) => row(id, title)),
  });
  client.setQueryData(key, held());
  const waiting: (() => void)[] = [];
  let reads = 0;
  const stop = new QueryObserver(client, {
    queryKey: key,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: (): Promise<ProjectSnapshot> => {
      reads += 1;
      const then = held();
      return new Promise((resolve) => {
        waiting.push(() => {
          resolve(then);
        });
      });
    },
  }).subscribe(() => undefined);
  const saves: ((title: string) => void)[] = [];
  const changes = optimisticChanges({
    client,
    workspaceId: WORKSPACE,
    projectId: PROJECT,
    api: {
      // Never answered: a change of many stays under way.
      changeWorkItems: () => new Promise(() => undefined),
      updateWorkItem: (_workspace, itemId) =>
        new Promise((resolve) => {
          saves.push((title) => {
            titles.set(itemId, title);
            resolve(answerOf(row(itemId, title)));
          });
        }),
    },
    read: () => Promise.reject(new Error('not read')),
    readAll: () => Promise.resolve([]),
    onMoveBack: () => undefined,
  });
  return {
    client,
    changes,
    titles,
    reads: (): number => reads,
    told: (): void => {
      projectChanged(client, WORKSPACE, PROJECT, 'values');
    },
    /** Every read on its way answers. */
    answerReads: async (): Promise<void> => {
      await flush();
      for (const answer of waiting.splice(0)) answer();
      await flush();
    },
    saved: async (title: string): Promise<void> => {
      await flush();
      saves.shift()?.(title);
      await flush();
    },
    title: (id: string): string | undefined =>
      client.getQueryData<ProjectSnapshot>(key)?.items.find((item) => item.id === id)?.title,
    stop: (): void => {
      stop();
      client.clear();
    },
  };
};

describe('a project told of as changed while the person saves (D-514)', () => {
  test('a frame heard during a save does not put the old words back over it', async () => {
    const screen = aScreen();
    const saving = screen.changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    screen.told();
    await screen.saved('Yeni');
    await saving;
    await screen.answerReads();
    expect(screen.title(ITEM)).toBe('Yeni');
    expect(screen.reads()).toBe(1);
    screen.stop();
  });

  test('a read the save let go is made again once the save has ended', async () => {
    const screen = aScreen();
    screen.titles.set(OTHER, 'Başkasının sözü');
    screen.told();
    const saving = screen.changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    await screen.saved('Yeni');
    await saving;
    await screen.answerReads();
    expect(screen.title(OTHER)).toBe('Başkasının sözü');
    expect(screen.title(ITEM)).toBe('Yeni');
    expect(screen.reads()).toBe(2);
    screen.stop();
  });

  test('several saves and several frames cost one read, after the last save', async () => {
    const screen = aScreen();
    const first = screen.changes.change(ITEM, { title: 'Bir' }, { title: 'Bir' });
    const second = screen.changes.change(OTHER, { title: 'İki' }, { title: 'İki' });
    screen.told();
    screen.told();
    await screen.saved('Bir');
    await first;
    screen.told();
    expect(screen.reads()).toBe(0);
    await screen.saved('İki');
    await second;
    await screen.answerReads();
    expect(screen.reads()).toBe(1);
    expect([screen.title(ITEM), screen.title(OTHER)]).toEqual(['Bir', 'İki']);
    screen.stop();
  });

  test('frames one after another cost the read on its way and one after it, however many', async () => {
    const screen = aScreen();
    for (let write = 0; write < 8; write += 1) screen.told();
    await screen.answerReads();
    await screen.answerReads();
    await screen.answerReads();
    expect(screen.reads()).toBe(2);
    screen.stop();
  });

  test('a frame heard during a change of many reads nothing over it', async () => {
    const screen = aScreen();
    void screen.changes.changeMany(
      [{ from: row(ITEM, 'İş 1'), shown: { title: 'Yeni' }, request: { priority: 'high' } }],
      { here: () => true },
    );
    screen.told();
    await screen.answerReads();
    expect(screen.reads()).toBe(0);
    expect(screen.title(ITEM)).toBe('Yeni');
    screen.stop();
  });

  test('a save nobody told anything during reads nothing', async () => {
    const screen = aScreen();
    const saving = screen.changes.change(ITEM, { title: 'Yeni' }, { title: 'Yeni' });
    await screen.saved('Yeni');
    await saving;
    await screen.answerReads();
    expect(screen.reads()).toBe(0);
    screen.stop();
  });

  test('a description’s save holds a frame’s read back as any save does', async () => {
    const screen = aScreen();
    const writing = screen.changes.write(ITEM, '2026-11-30T09:00:00.000Z', { body: 'not' });
    screen.told();
    expect(screen.reads()).toBe(0);
    await screen.saved('İş 1');
    await writing;
    await screen.answerReads();
    expect(screen.reads()).toBe(1);
    screen.stop();
  });

  test('a read let go for a label just made is made again', async () => {
    const screen = aScreen();
    screen.titles.set(OTHER, 'Başkasının sözü');
    screen.told();
    addLabelToSnapshot(screen.client, WORKSPACE, PROJECT, {
      id: '0199155c-9400-7b7f-8c11-2a4d3f9e1b70',
      name: 'Acil',
      tone: 'red',
    });
    await screen.answerReads();
    await screen.answerReads();
    expect(screen.title(OTHER)).toBe('Başkasının sözü');
    screen.stop();
  });
});
