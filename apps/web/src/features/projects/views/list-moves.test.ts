/** Where the List's keys and handles go among its lines (`list-moves.ts`). */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { closedAbove, itemBeside, itemRowBeside, rowAfterGone, treeStep } from './list-moves';
import type { GroupLine } from './group-lines';
import { headingsOf } from './sticky-group';
import type { Line } from './tree-lines';

const item = (id: string, parentId: string | null): SnapshotItem => ({
  id,
  rank: 'V',
  number: 1,
  priority: 'none',
  commentCount: 0,
  parentId,
  depth: parentId === null ? 1 : 2,
  typeId: 'type-task',
  title: id,
  state: 'open',
  statusId: 'todo',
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

const row = (
  id: string,
  parentId: string | null,
  over: { readonly level?: number; readonly expanded?: boolean; readonly children?: boolean } = {},
): Line & { kind: 'item' } => ({
  kind: 'item',
  item: item(id, parentId),
  level: over.level ?? (parentId === null ? 1 : 2),
  depth: 0,
  last: false,
  hasChildren: over.children ?? false,
  expanded: over.expanded ?? false,
  overdueBelow: 0,
});

const stage = (id: string, expanded: boolean): Line & { kind: 'stage' } => ({
  kind: 'stage',
  item: item(id, null),
  level: 1,
  hasChildren: true,
  expanded,
  overdueBelow: 0,
});

const group = (fold: string, expanded: boolean): GroupLine => ({
  kind: 'group',
  key: `group:${fold}`,
  fold,
  level: 1,
  title: fold,
  count: 1,
  hue: 'neutral',
  mark: null,
  expanded,
});

const addLine: Line = { kind: 'add', key: 'add:a', stage: item('a', null) };

const openParent = row('parent', 'a', { children: true, expanded: true });
const foldedStage = stage('b', false);

/** Stage a, open, with a parent holding one sub-task, its add line, and stage b, folded. */
const plan: readonly Line[] = [
  stage('a', true),
  openParent,
  row('child', 'parent', { level: 3 }),
  row('leaf', 'a'),
  addLine,
  foldedStage,
];

const indexOf = (lines: readonly Line[]): ReadonlyMap<string, number> =>
  new Map(
    lines.flatMap((line, at) =>
      line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
    ),
  );

const stepOn = (
  lines: readonly Line[],
  key: string,
  at: number,
  over: { readonly grouped?: boolean; readonly hasCells?: boolean } = {},
): ReturnType<typeof treeStep> =>
  treeStep(key, at, {
    lines,
    headings: headingsOf(lines),
    grouped: over.grouped ?? false,
    hasCells: over.hasCells ?? true,
    index: indexOf(lines),
  });

describe('the item beside one', () => {
  test('is the next one drawn, past an add line, a heading among them', () => {
    expect(itemBeside(plan, 3, 1)).toBe('b');
    expect(itemBeside(plan, 5, -1)).toBe('leaf');
  });

  test('is none past either end', () => {
    expect(itemBeside(plan, 5, 1)).toBeNull();
    expect(itemBeside(plan, 0, -1)).toBeNull();
  });

  test('for a range of rows, is a row of an item and never a heading', () => {
    expect(itemRowBeside(plan, 1, 1)).toEqual({ at: 2, itemId: 'child' });
    expect(itemRowBeside(plan, 3, 1)).toBeNull();
    expect(itemRowBeside(plan, 1, -1)).toBeNull();
  });
});

describe('the branches closed above an item', () => {
  const items = [item('a', null), item('parent', 'a'), item('child', 'parent')];

  test('are those not open yet, from its parent up', () => {
    expect(closedAbove(items, 'parent', new Set())).toEqual(['parent', 'a']);
    expect(closedAbove(items, 'parent', new Set(['parent']))).toEqual(['a']);
    expect(closedAbove(items, null, new Set())).toEqual([]);
  });

  test('end at a parent the project does not hold', () => {
    expect(closedAbove(items, 'elsewhere', new Set())).toEqual(['elsewhere']);
  });
});

describe('the row that takes the focus after a delete', () => {
  test('is the first after the deleted ones that stays, what is under them gone with them', () => {
    expect(rowAfterGone(plan, new Set(['parent']))?.item.id).toBe('leaf');
  });

  test('is the last before them when nothing after them stays', () => {
    expect(rowAfterGone(plan.slice(0, 5), new Set(['leaf']))?.item.id).toBe('child');
  });

  test('is none when none of them is drawn, or nothing stays', () => {
    expect(rowAfterGone(plan, new Set(['elsewhere']))).toBeUndefined();
    expect(rowAfterGone([row('only', null)], new Set(['only']))).toBeUndefined();
  });
});

describe('← and → on a line of the plan', () => {
  test('open and close a branch, the focus staying on it', () => {
    expect(stepOn(plan, 'ArrowLeft', 1)).toEqual({
      to: 1,
      turn: { line: openParent, open: false },
    });
    expect(stepOn(plan, 'ArrowRight', 5)).toEqual({
      to: 5,
      turn: { line: foldedStage, open: true },
    });
  });

  test('go up to the parent, and from an open heading to its first line', () => {
    expect(stepOn(plan, 'ArrowLeft', 2)).toEqual({ to: 1 });
    expect(stepOn(plan, 'ArrowRight', 0)).toEqual({ to: 1 });
  });

  test('→ on an open item is its cells’ at a desk, and goes under it where it has none', () => {
    expect(stepOn(plan, 'ArrowRight', 1)).toEqual({ to: null });
    expect(stepOn(plan, 'ArrowRight', 1, { hasCells: false })).toEqual({ to: 2 });
  });

  test('do nothing on a leaf’s →, a top item’s ←, an add line, or for another key', () => {
    expect(stepOn(plan, 'ArrowRight', 3)).toEqual({ to: null });
    expect(stepOn([row('top', null)], 'ArrowLeft', 0)).toEqual({ to: null });
    expect(stepOn(plan, 'ArrowLeft', 4)).toEqual({ to: null });
    expect(stepOn(plan, 'ArrowDown', 1)).toEqual({ to: null });
  });
});

describe('← and → on a grouped List', () => {
  const openGroup = group('todo', true);
  const foldedGroup = group('done', false);
  const lines: readonly Line[] = [openGroup, row('one', null, { children: true }), foldedGroup];
  const step = (key: string, at: number): ReturnType<typeof treeStep> =>
    stepOn(lines, key, at, { grouped: true });

  test('fold and open a group’s heading, and → on an open one goes to its first item', () => {
    expect(step('ArrowLeft', 0)).toEqual({ to: 0, turn: { line: openGroup, open: false } });
    expect(step('ArrowRight', 2)).toEqual({ to: 2, turn: { line: foldedGroup, open: true } });
    expect(step('ArrowRight', 0)).toEqual({ to: 1 });
    expect(step('ArrowLeft', 2)).toEqual({ to: null });
  });

  test('← on an item goes up to its heading, and its branch never opens there', () => {
    expect(step('ArrowLeft', 1)).toEqual({ to: 0 });
    expect(step('ArrowRight', 1)).toEqual({ to: null });
  });
});

describe('the keys among sub-groups (D-542)', () => {
  const sub = (fold: string, expanded: boolean): GroupLine => ({
    ...group(fold, expanded),
    level: 2,
  });
  const ada = sub('todo/ada', true);
  /** An open group of two sub-groups, the second folded, then a folded group. */
  const levels: readonly Line[] = [
    group('todo', true),
    ada,
    row('first', null, { level: 1 }),
    row('second', null, { level: 1 }),
    sub('todo/ilker', false),
    group('done', false),
  ];
  const step = (key: string, at: number): ReturnType<typeof treeStep> =>
    stepOn(levels, key, at, { grouped: true });

  test('→ goes from an open group to its first sub-group, and on to that one’s first item', () => {
    expect(step('ArrowRight', 0)).toEqual({ to: 1 });
    expect(step('ArrowRight', 1)).toEqual({ to: 2 });
  });

  test('← goes from an item to its sub-group, folds it, and from a folded one to its group', () => {
    expect(step('ArrowLeft', 3)).toEqual({ to: 1 });
    expect(step('ArrowLeft', 1)).toEqual({ to: 1, turn: { line: ada, open: false } });
    expect(step('ArrowLeft', 4)).toEqual({ to: 0 });
    expect(step('ArrowLeft', 5)).toEqual({ to: null });
  });

  test('→ on an open heading with nothing under it stays: the next one is not its own', () => {
    const empty: readonly Line[] = [ada, sub('todo/ilker', true)];
    expect(stepOn(empty, 'ArrowRight', 0, { grouped: true })).toEqual({ to: null });
  });
});
