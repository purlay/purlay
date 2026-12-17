import { describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { buildTree, type SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { revealed, useRevealed } from './revealed';

installDom();

const item = (id: string, parentId: string | null): SnapshotItem => ({
  id,
  rank: 'V',
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId,
  depth: parentId === null ? 1 : 2,
  typeId: 'type',
  title: id,
  state: 'open',
  statusId: 'status',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-12-01T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
});

/** What a search left: a folded stage with a match under it, a task with a match under it, and a stage with nothing found. */
const FOUND = buildTree(
  [
    item('stage-a', null),
    item('task-1', 'stage-a'),
    item('sub-1', 'task-1'),
    item('stage-b', null),
  ],
  [],
  { compareTitles: (a, b) => a.localeCompare(b) },
);

describe('what a search finds is shown wherever it is', () => {
  test('every branch holding a match is open, the person’s own kept, those closed meanwhile closed', () => {
    expect([...revealed(new Set(['stage-c']), FOUND, new Set())].toSorted()).toEqual([
      'stage-a',
      'stage-c',
      'task-1',
    ]);
    expect([...revealed(new Set(), FOUND, new Set(['task-1']))]).toEqual(['stage-a']);
  });

  test('while narrowed a toggle folds only the search’s view; cleared, the person’s branches are as they were', () => {
    const stored = new Set<string>(['stage-b']);
    const toggled: [string, boolean][] = [];
    const storedToggle = (id: string, open: boolean): void => {
      toggled.push([id, open]);
    };
    const { result, rerender } = renderHook(
      ({ narrowed }: { narrowed: boolean }) =>
        useRevealed({ expanded: stored, toggle: storedToggle }, FOUND, narrowed),
      { initialProps: { narrowed: true } },
    );
    expect(result.current.expanded.has('stage-a')).toBe(true);
    act(() => {
      result.current.toggle('stage-a', false);
    });
    expect(result.current.expanded.has('stage-a')).toBe(false);
    expect(toggled).toEqual([]);
    act(() => {
      result.current.toggle('stage-a', true);
    });
    expect(result.current.expanded.has('stage-a')).toBe(true);
    rerender({ narrowed: false });
    expect(result.current.expanded).toBe(stored);
    act(() => {
      result.current.toggle('stage-b', false);
    });
    expect(toggled).toEqual([['stage-b', false]]);
  });
});
