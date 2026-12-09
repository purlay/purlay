import { describe, expect, test } from 'bun:test';
import { targetAt } from './my-work-drag';
import type { SectionKey } from './model';

type Kind = 'head' | 'item' | 'add' | 'empty';

/** Lines 48 tall from 0, as the list would draw them: [kind, section, index, collapsed]. */
const laid = (
  ...lines: readonly (readonly [Kind, SectionKey, number?, boolean?])[]
): Parameters<typeof targetAt>[0] =>
  lines.map(([kind, section, index = 0, collapsed = false], at) => ({
    kind,
    section,
    index,
    itemId: kind === 'item' ? `${section}${String(index)}` : null,
    collapsed,
    box: { top: at * 48, bottom: at * 48 + 48, height: 48 } as DOMRect,
  }));

// To plan with one row; Do today with two; Do next week collapsed; Do later empty.
const LINES = laid(
  ['head', 'plan'],
  ['item', 'plan', 0],
  ['add', 'plan'],
  ['head', 'today'],
  ['item', 'today', 0],
  ['item', 'today', 1],
  ['add', 'today'],
  ['head', 'next_week', 0, true],
  ['head', 'later'],
  ['empty', 'later'],
  ['add', 'later'],
);
const fromPlan = { itemId: 'plan0', from: 'plan', fromIndex: 0 } as const;
const fromToday = { itemId: 'today0', from: 'today', fromIndex: 0 } as const;

describe('the slot under the pointer', () => {
  test('over a row: before it in its top half, after it in its bottom half, the line at that edge', () => {
    expect(targetAt(LINES, 4 * 48 + 10, fromPlan, 0)).toEqual({
      section: 'today',
      index: 0,
      whole: false,
      lineTop: 4 * 48,
    });
    expect(targetAt(LINES, 5 * 48 + 40, fromPlan, 0)).toEqual({
      section: 'today',
      index: 2,
      whole: false,
      lineTop: 6 * 48,
    });
  });

  test('counted without the carried row when it is below its own place', () => {
    expect(targetAt(LINES, 5 * 48 + 40, fromToday, 0)?.index).toBe(1);
  });

  test("a section's heading puts it first; its add line, last; the line drawn in the list's box", () => {
    expect(targetAt(LINES, 3 * 48 + 5, fromPlan, 100)).toEqual({
      section: 'today',
      index: 0,
      whole: false,
      lineTop: 4 * 48 - 100,
    });
    expect(targetAt(LINES, 6 * 48 + 5, fromPlan, 0)).toEqual({
      section: 'today',
      index: 2,
      whole: false,
      lineTop: 6 * 48,
    });
  });

  test('a collapsed or empty section takes the drop into its whole heading', () => {
    expect(targetAt(LINES, 7 * 48 + 5, fromPlan, 0)).toEqual({
      section: 'next_week',
      index: 0,
      whole: true,
      lineTop: null,
    });
    expect(targetAt(LINES, 8 * 48 + 5, fromPlan, 0)?.whole).toBe(true);
    expect(targetAt(LINES, 9 * 48 + 5, fromPlan, 0)?.whole).toBe(true);
  });

  test("an empty section's add line puts it at its top", () => {
    expect(targetAt(LINES, 10 * 48 + 5, fromPlan, 0)).toEqual({
      section: 'later',
      index: 0,
      whole: false,
      lineTop: 10 * 48,
    });
  });

  test('To plan takes an item from a section whole, and nothing from itself', () => {
    expect(targetAt(LINES, 48 + 5, fromToday, 0)).toEqual({
      section: 'plan',
      index: 0,
      whole: true,
      lineTop: null,
    });
    expect(targetAt(LINES, 48 + 5, fromPlan, 0)).toBeNull();
  });

  test('below the last line is the last line; above the first or with no line, nowhere', () => {
    expect(targetAt(LINES, 40 * 48, fromPlan, 0)?.section).toBe('later');
    expect(targetAt(LINES, -10, fromPlan, 0)).toBeNull();
    expect(targetAt([], 10, fromPlan, 0)).toBeNull();
  });
});
