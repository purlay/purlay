/**
 * The head's numbers after a change (D-374): the progress and the people with items, worked out from the rows a patch told
 * when it told them, are the numbers counted whole; and the same numbers keep the same objects, so the head is not drawn again.
 */
import { describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { ProjectDetail, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { patchSnapshot, projectSnapshotKey } from './project-store';
import { useAssigneeIds, useProgress } from './project-tallies';

installDom();

const WORKSPACE = 'workspace-1';
const PROJECT_ID = 'project-1';
const STAGE = 'type-stage';
const TASK = 'type-task';
const project = {
  types: [
    { id: STAGE, contains: true },
    { id: TASK, contains: false },
  ],
} as unknown as ProjectDetail;

const row = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id: `item-${String(n).padStart(2, '0')}`,
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: n === 1 ? null : 'item-01',
  depth: n === 1 ? 1 : 2,
  typeId: n === 1 ? STAGE : TASK,
  title: `İş ${String(n)}`,
  state: 'open',
  statusId: 'todo',
  assigneeId: n % 2 === 0 ? 'ayse' : null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-12-01T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  ...over,
});

const seeded = (): { client: QueryClient; items: () => readonly SnapshotItem[] } => {
  const client = new QueryClient();
  const snapshot: ProjectSnapshot = {
    projectId: PROJECT_ID,
    items: Array.from({ length: 6 }, (_, at) => row(at + 1)),
  };
  client.setQueryData(projectSnapshotKey(WORKSPACE, PROJECT_ID), snapshot);
  return {
    client,
    items: () =>
      client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT_ID))?.items ?? [],
  };
};

const whole = (items: readonly SnapshotItem[]): { done: number; total: number } => {
  const work = items.filter((each) => each.typeId === TASK);
  return { done: work.filter((each) => each.state === 'done').length, total: work.length };
};

describe('the head after a patch', () => {
  test('its progress from the told rows is the progress counted whole, the same object while it is the same', () => {
    const { client, items } = seeded();
    const hook = renderHook(({ list }) => useProgress(project, list), {
      initialProps: { list: items() },
    });
    expect(hook.result.current).toEqual({ done: 0, total: 5 });
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(3, { state: 'done', statusId: 'done' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toEqual(whole(items()));
    const done = hook.result.current;
    // A change between two open statuses moves nothing: the same object.
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(4, { statusId: 'doing' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toBe(done);
    // The stage itself done is not counted.
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(1, { state: 'done', statusId: 'done' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toEqual(whole(items()));
    // Two patches before a render are not told: counted whole all the same.
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(5, { state: 'done', statusId: 'done' }));
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(6, { state: 'done', statusId: 'done' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toEqual(whole(items()));
  });

  test('the people with items stay the same list while nobody’s items change hands, and follow when they do', () => {
    const { client, items } = seeded();
    const hook = renderHook(({ list }) => useAssigneeIds(list), {
      initialProps: { list: items() },
    });
    const first = hook.result.current;
    expect(first).toEqual(['ayse']);
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(2, { state: 'done', statusId: 'done' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toBe(first);
    patchSnapshot(client, WORKSPACE, PROJECT_ID, row(3, { assigneeId: 'bora' }));
    hook.rerender({ list: items() });
    expect(hook.result.current).toEqual(['ayse', 'bora']);
  });
});
