/**
 * A read of a project's definitions beside its items (D-514). The definitions change nothing of how old the items are; an
 * answer asked before the items were last written is asked anew; values stay with their fields and options by id; a server
 * that asks for a wait is given it.
 */
import { describe, expect, jest, test } from 'bun:test';
import { focusManager, QueryObserver, type QueryClient } from '@tanstack/react-query';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import { createQueryClient } from '../../app/query-client';
import { ApiError } from '../../data/errors';
import { HELD_READ_WAIT_MS } from '../../data/held-read';
import { projectChanged } from '../../data/project-cache';
import { createProjectReads } from '../../realtime/project-reads';
import { backToRealClock } from '../../testing/real-clock';
import { keepSnapshotDefinitions, projectSnapshotKey, putFieldInSnapshot } from './project-store';

const WS = '0199155c-9400-7b7f-8c11-2a4d3f9e1b01';
const PROJECT = '0199155c-9400-7b7f-8c11-2a4d3f9e1b02';
const KEY = projectSnapshotKey(WS, PROJECT);
const FOUR_MINUTES_MS = 240_000;

const select = (name: string, order: readonly string[]): ProjectField => ({
  id: 'stage',
  name,
  kind: 'select',
  options: order.map((id) => ({ id, name: id, tone: 'neutral' as const })),
});
const NOTE: ProjectField = { id: 'note', name: 'Not', kind: 'text' };
const snapshot = (
  fields: readonly ProjectField[],
  values: Record<string, number | string>,
): ProjectSnapshot => ({
  projectId: PROJECT,
  fields: [...fields],
  items: [{ id: 'item', values } as unknown as SnapshotItem],
  links: [],
  linkedItems: [],
});

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
};
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Asked<Answer> {
  readonly answer: (value: Answer) => void;
  readonly fail: (error: unknown) => void;
}

interface HeldProject {
  readonly client: QueryClient;
  readonly items: readonly Asked<ProjectSnapshot>[];
  readonly fields: readonly Asked<readonly ProjectField[]>[];
  readonly watch: () => void;
  readonly held: () => ProjectSnapshot | undefined;
  readonly done: () => void;
}

/** A held project on screen over a server that answers each read when the test says. */
const aProject = (held: ProjectSnapshot, { watched = true } = {}): HeldProject => {
  const client: QueryClient = createQueryClient({ retries: 0, random: () => 0 });
  client.mount();
  const items: Asked<ProjectSnapshot>[] = [];
  const fields: Asked<readonly ProjectField[]>[] = [];
  keepSnapshotDefinitions(
    client,
    {
      projectFields: () =>
        new Promise((resolve, fail) => {
          fields.push({
            answer: (value) => {
              resolve({ projectId: PROJECT, fields: [...value] });
            },
            fail,
          });
        }),
    },
    () => 0,
  );
  client.setQueryData(KEY, held, { updatedAt: Date.now() - FOUR_MINUTES_MS });
  const watch = (): void => {
    new QueryObserver<ProjectSnapshot>(client, {
      queryKey: KEY,
      queryFn: (): Promise<ProjectSnapshot> =>
        new Promise((answer, fail) => {
          items.push({ answer, fail });
        }),
      staleTime: watched ? Number.POSITIVE_INFINITY : 30_000,
      refetchOnWindowFocus: 'always',
    }).subscribe(() => undefined);
  };
  if (watched) watch();
  return {
    client,
    items,
    fields,
    watch,
    held: () => client.getQueryData<ProjectSnapshot>(KEY),
    done: (): void => {
      client.unmount();
      client.clear();
    },
  };
};

describe('the definitions beside the items (D-514)', () => {
  test('a project not on screen and marked stale is still read when opened', async () => {
    const project = aProject(snapshot([], {}), { watched: false });
    await project.client.invalidateQueries({ queryKey: KEY });
    projectChanged(project.client, WS, PROJECT, 'fields');
    await settle();
    project.fields[0]?.answer([NOTE]);
    await settle();
    expect(project.held()?.fields).toEqual([NOTE]);
    project.watch();
    await settle();
    expect(project.items).toHaveLength(1);
    project.done();
  });

  test('a failed read of the items stays failed', async () => {
    const project = aProject(snapshot([], {}));
    projectChanged(project.client, WS, PROJECT, 'values');
    await settle();
    project.items[0]?.fail(new ApiError(503, 'DATABASE_UNAVAILABLE', 'busy'));
    await settle();
    projectChanged(project.client, WS, PROJECT, 'fields');
    await settle();
    project.fields[0]?.answer([NOTE]);
    await settle();
    expect(project.client.getQueryState(KEY)?.status).toBe('error');
    project.done();
  });

  test('items whose read failed are still read again by themselves (D-515)', async () => {
    const project = aProject(snapshot([], {}));
    projectChanged(project.client, WS, PROJECT, 'values');
    await settle();
    project.items[0]?.fail(new ApiError(503, 'DATABASE_UNAVAILABLE', 'busy'));
    await settle();
    projectChanged(project.client, WS, PROJECT, 'fields');
    await settle();
    project.fields[0]?.answer([NOTE]);
    await settle();
    const query = project.client.getQueryCache().find({ queryKey: KEY, exact: true });
    const interval = project.client.getDefaultOptions().queries?.refetchInterval;
    expect(typeof interval === 'function' && query !== undefined && interval(query)).toBe(
      HELD_READ_WAIT_MS,
    );
    project.done();
  });

  test('an answer asked before the items were read again is not put over them, and is asked anew', async () => {
    const stage = select('Aşama', ['o1', 'o2']);
    const project = aProject(snapshot([stage], { '0': 1 }));
    projectChanged(project.client, WS, PROJECT, 'fields');
    await settle();
    void project.client.refetchQueries({ queryKey: KEY });
    await settle();
    project.items[0]?.answer(snapshot([stage, NOTE], { '0': 1, '1': 'yeni' }));
    await settle();
    project.fields[0]?.answer([stage]);
    await settle();
    expect(project.held()?.items[0]?.values).toEqual({ '0': 1, '1': 'yeni' });
    expect(project.fields).toHaveLength(2);
    project.fields[1]?.answer([stage, NOTE]);
    await settle();
    expect(project.held()?.items[0]?.values).toEqual({ '0': 1, '1': 'yeni' });
    expect(project.items).toHaveLength(1);
    project.done();
  });

  test('an own rename whose answer carries another’s order leaves the item its option', () => {
    const project = aProject(snapshot([select('Aşama', ['o1', 'o2'])], { '0': 1 }));
    putFieldInSnapshot(project.client, WS, PROJECT, select('Adım', ['o2', 'o1']));
    expect(project.held()?.items[0]?.values).toEqual({ '0': 0 });
    project.done();
  });

  test('a hidden tab told of the fields reads the items once when it is seen', async () => {
    const project = aProject(snapshot([], {}));
    focusManager.setFocused(false);
    const reads = createProjectReads({
      client: project.client,
      schedule: (run) => {
        run();
        return (): void => undefined;
      },
      random: () => 0,
    });
    reads.owe(WS, PROJECT, 'fields');
    focusManager.setFocused(true);
    await settle();
    project.fields[0]?.answer([NOTE]);
    await settle();
    for (const each of project.items) each.answer(snapshot([NOTE], {}));
    await settle();
    expect({ items: project.items.length, fields: project.fields.length }).toEqual({
      items: 1,
      fields: 0,
    });
    focusManager.setFocused(undefined);
    project.done();
  });

  test.each([
    [503, 'DATABASE_UNAVAILABLE', null, 2_000],
    [429, 'RATE_LIMITED', 30, 30_000],
  ] as const)(
    'a %i on the definitions is asked again after the wait, never the items at once',
    async (status, code, retryAfter, wait) => {
      jest.useFakeTimers();
      try {
        const project = aProject(snapshot([], {}));
        projectChanged(project.client, WS, PROJECT, 'fields');
        await flush();
        project.fields[0]?.fail(
          new ApiError(status, code, 'busy', {}, undefined, [], null, null, null, retryAfter),
        );
        await flush();
        projectChanged(project.client, WS, PROJECT, 'fields');
        await flush();
        jest.advanceTimersByTime(wait - 1);
        await flush();
        expect({ items: project.items.length, fields: project.fields.length }).toEqual({
          items: 0,
          fields: 1,
        });
        jest.advanceTimersByTime(1);
        await flush();
        expect(project.fields).toHaveLength(2);
        project.done();
      } finally {
        backToRealClock();
      }
    },
  );

  test('a server without the route answers 404: the items are read, once', async () => {
    const project = aProject(snapshot([], {}));
    projectChanged(project.client, WS, PROJECT, 'fields');
    await settle();
    project.fields[0]?.fail(new ApiError(404, 'ROUTE_NOT_FOUND', 'no'));
    await settle();
    expect({ items: project.items.length, fields: project.fields.length }).toEqual({
      items: 1,
      fields: 1,
    });
    project.done();
  });
});
