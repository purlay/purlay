/** What edits in place in the List's cells (`cell-edit.ts`, D-448): the columns, Tab's walk, and a typed title or estimate. */
import { describe, expect, test } from 'bun:test';
import { ESTIMATE_MAX_MINUTES, WORK_ITEM_TITLE_MAX } from '@purlay/types';
import {
  editableColumnsOf,
  isEditableColumn,
  itemLineFrom,
  readEstimateDraft,
  readTitle,
  tabStep,
} from './cell-edit';

const DRAWN = ['check', 'title', 'status', 'assignee', 'due', 'priority', 'estimate', 'edited'];

describe('the columns edited in place', () => {
  test('are the title and the estimate, in the order the view draws them', () => {
    expect(editableColumnsOf(DRAWN, true)).toEqual(['title', 'estimate']);
    expect(editableColumnsOf(['check', 'estimate', 'title'], true)).toEqual(['estimate', 'title']);
    expect(isEditableColumn('status')).toBe(false);
    expect(isEditableColumn(null)).toBe(false);
  });

  test('are none without the right to change items, or on a phone, whose row has no columns', () => {
    expect(editableColumnsOf(DRAWN, false)).toEqual([]);
    expect(editableColumnsOf(null, true)).toEqual([]);
  });

  test('leave out a hidden column', () => {
    expect(editableColumnsOf(['check', 'title', 'status'], true)).toEqual(['title']);
  });
});

describe('Tab from an editor', () => {
  const editable = editableColumnsOf(DRAWN, true);

  test('moves to the next cell edited in place, over the read-only ones between', () => {
    expect(tabStep(editable, 'title', false)).toEqual({ row: 'same', column: 'estimate' });
    expect(tabStep(editable, 'estimate', true)).toEqual({ row: 'same', column: 'title' });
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
