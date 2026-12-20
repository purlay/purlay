/** What edits in place in the List's cells (`cell-edit.ts`, D-448): the columns, Tab's walk, and a typed title or estimate. */
import { describe, expect, test } from 'bun:test';
import { ESTIMATE_MAX_MINUTES, WORK_ITEM_TITLE_MAX } from '@purlay/types';
import {
  dayBoundsOf,
  editableColumnsOf,
  isChosenColumn,
  isEditableColumn,
  itemLineFrom,
  readEstimateDraft,
  readTitle,
  tabStep,
} from './cell-edit';

const DRAWN = ['check', 'title', 'status', 'assignee', 'due', 'priority', 'estimate', 'edited'];

describe('the columns edited in place', () => {
  test('are every field but who made and changed it and when, in the order the view draws them', () => {
    expect(editableColumnsOf(DRAWN, true)).toEqual([
      'title',
      'status',
      'assignee',
      'due',
      'priority',
      'estimate',
    ]);
    expect(editableColumnsOf(['check', 'estimate', 'start', 'title'], true)).toEqual([
      'estimate',
      'start',
      'title',
    ]);
    expect(isEditableColumn('edited')).toBe(false);
    expect(isEditableColumn('createdBy')).toBe(false);
    expect(isEditableColumn(null)).toBe(false);
  });

  test('are none without the right to change items, or on a phone, whose row has no columns', () => {
    expect(editableColumnsOf(DRAWN, false)).toEqual([]);
    expect(editableColumnsOf(null, true)).toEqual([]);
  });

  test('leave out a hidden column', () => {
    expect(editableColumnsOf(['check', 'title', 'edited'], true)).toEqual(['title']);
  });

  test('are typed into (the title, the estimate) or chosen from (a menu, a picker)', () => {
    expect(isChosenColumn('title')).toBe(false);
    expect(isChosenColumn('estimate')).toBe(false);
    for (const column of ['status', 'assignee', 'start', 'due', 'priority'] as const)
      expect(isChosenColumn(column)).toBe(true);
  });
});

describe('the days a start or a due date may pick', () => {
  test('a start no later than the due date, a due date no earlier than the start', () => {
    const item = { startsOn: '2026-12-10', dueOn: '2026-12-23' };
    expect(dayBoundsOf(item, 'start')).toEqual({ kind: 'max', day: '2026-12-23' });
    expect(dayBoundsOf(item, 'due')).toEqual({ kind: 'min', day: '2026-12-10' });
  });

  test('without the other day of the pair, any day', () => {
    expect(dayBoundsOf({ startsOn: null, dueOn: '2026-12-23' }, 'due')).toEqual({ kind: 'none' });
    expect(dayBoundsOf({ startsOn: '2026-12-10', dueOn: null }, 'start')).toEqual({
      kind: 'none',
    });
  });
});

describe('Tab from an editor', () => {
  const editable = editableColumnsOf(['check', 'title', 'edited', 'estimate'], true);

  test('moves to the next cell edited in place, over the read-only ones between', () => {
    expect(tabStep(editable, 'title', false)).toEqual({ row: 'same', column: 'estimate' });
    expect(tabStep(editable, 'estimate', true)).toEqual({ row: 'same', column: 'title' });
    expect(tabStep(editableColumnsOf(DRAWN, true), 'title', false)).toEqual({
      row: 'same',
      column: 'status',
    });
  });

  test('past the row’s last goes to the next row’s first, and Shift+Tab before its first to the previous row’s last', () => {
    expect(tabStep(editable, 'estimate', false)).toEqual({ row: 'next', column: 'title' });
    expect(tabStep(editable, 'title', true)).toEqual({ row: 'previous', column: 'estimate' });
  });

  test('with one column edited in place, stays in that column a row on', () => {
    expect(tabStep(['title'], 'title', false)).toEqual({ row: 'next', column: 'title' });
  });

  test('from a column that is not edited in place goes nowhere', () => {
    expect(tabStep(['title'], 'estimate', false)).toBeNull();
  });

  test('passes over headings and add lines to the next item, and stops at the ends', () => {
    const lines = [{ kind: 'item' }, { kind: 'group' }, { kind: 'add' }, { kind: 'item' }] as const;
    expect(itemLineFrom(lines, 0, false)).toBe(3);
    expect(itemLineFrom(lines, 3, true)).toBe(0);
    expect(itemLineFrom(lines, 3, false)).toBeNull();
    expect(itemLineFrom(lines, 0, true)).toBeNull();
  });
});

describe('a typed title', () => {
  test('is saved trimmed, from one character to the most the server takes', () => {
    expect(readTitle('  Kira sözleşmesi ')).toEqual({ kind: 'title', title: 'Kira sözleşmesi' });
    expect(readTitle('a')).toEqual({ kind: 'title', title: 'a' });
    const longest = 'x'.repeat(WORK_ITEM_TITLE_MAX);
    expect(readTitle(longest)).toEqual({ kind: 'title', title: longest });
  });

  test('empty, of only spaces, or one character too long is not saved', () => {
    expect(readTitle('')).toEqual({ kind: 'invalid' });
    expect(readTitle('   ')).toEqual({ kind: 'invalid' });
    expect(readTitle('x'.repeat(WORK_ITEM_TITLE_MAX + 1))).toEqual({ kind: 'invalid' });
  });

  test('keeps Turkish letters as typed: İ and ı are not folded', () => {
    expect(readTitle('İzmir ılık')).toEqual({ kind: 'title', title: 'İzmir ılık' });
  });
});

describe('a typed estimate', () => {
  test('reads hours, h:mm, a decimal comma and Turkish units', () => {
    expect(readEstimateDraft('2h')).toEqual({ kind: 'minutes', minutes: 120 });
    expect(readEstimateDraft('1:30')).toEqual({ kind: 'minutes', minutes: 90 });
    expect(readEstimateDraft('1,5')).toEqual({ kind: 'minutes', minutes: 90 });
    expect(readEstimateDraft('6 sa')).toEqual({ kind: 'minutes', minutes: 360 });
  });

  test('empty clears it', () => {
    expect(readEstimateDraft('')).toEqual({ kind: 'minutes', minutes: null });
  });

  test('words and days are refused: the product has no working day’s length', () => {
    expect(readEstimateDraft('two hours')).toEqual({ kind: 'invalid', why: 'unreadable' });
    expect(readEstimateDraft('2d')).toEqual({ kind: 'invalid', why: 'unreadable' });
  });

  test('past the most the server takes is refused as too long', () => {
    expect(readEstimateDraft('1000h')).toEqual({ kind: 'invalid', why: 'tooLong' });
    expect(readEstimateDraft(`${String(ESTIMATE_MAX_MINUTES / 60)}h`)).toEqual({
      kind: 'minutes',
      minutes: ESTIMATE_MAX_MINUTES,
    });
  });
});
