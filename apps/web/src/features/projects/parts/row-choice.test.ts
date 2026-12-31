/**
 * The rows a person chooses for the bar at the foot (the List and My work): one, a range from the last one chosen, a range
 * grown by Shift+arrow, every row of a set; and what is chosen read against the rows still drawn.
 */
import { describe, expect, test } from 'bun:test';
import {
  chosenShown,
  extended,
  rangeStepOf,
  ranged,
  rowToReturnTo,
  toggled,
  type RangePress,
} from './row-choice';

const ORDER = ['a', 'b', 'c', 'd', 'e'];

describe('choosing rows', () => {
  test('a row is chosen, then let go, the others kept', () => {
    expect([...toggled(new Set(['a']), 'c')]).toEqual(['a', 'c']);
    expect([...toggled(new Set(['a', 'c']), 'a')]).toEqual(['c']);
  });

  test('a range is every row from the anchor to this one, either way, added to what is chosen', () => {
    expect([...ranged(new Set(['e']), ORDER, 'b', 'd')]).toEqual(['e', 'b', 'c', 'd']);
    expect([...ranged(new Set(), ORDER, 'd', 'b')]).toEqual(['b', 'c', 'd']);
  });

  test('a range with no anchor, or one no longer drawn, chooses the row alone', () => {
    expect([...ranged(new Set(), ORDER, null, 'c')]).toEqual(['c']);
    expect([...ranged(new Set(), ORDER, 'gone', 'c')]).toEqual(['c']);
  });

  test('Shift+arrow chooses the row it leaves and the row it reaches, growing from the row it started on', () => {
    const first = extended(new Set(), null, ORDER, 'b', 'c');
    expect([...first.chosen]).toEqual(['b', 'c']);
    expect(first.anchor).toBe('b');
    const second = extended(first.chosen, first.anchor, ORDER, 'c', 'd');
    expect([...second.chosen]).toEqual(['b', 'c', 'd']);
    expect(second.anchor).toBe('b');
  });

  test('Shift+arrow from a row not chosen starts a new range there, keeping what was chosen before', () => {
    const next = extended(new Set(['a']), 'a', ORDER, 'd', 'e');
    expect([...next.chosen]).toEqual(['a', 'd', 'e']);
    expect(next.anchor).toBe('d');
  });

  test('Shift+↑/↓ with nothing else held asks for the row that way; no other press grows a range', () => {
    const press = (over: Partial<RangePress>): RangePress => ({
      key: 'ArrowDown',
      shiftKey: true,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      ...over,
    });
    expect(rangeStepOf(press({}))).toBe(1);
    expect(rangeStepOf(press({ key: 'ArrowUp' }))).toBe(-1);
    expect(rangeStepOf(press({ key: 'ArrowLeft' }))).toBeNull();
    expect(rangeStepOf(press({ shiftKey: false }))).toBeNull();
    for (const held of ['altKey', 'ctrlKey', 'metaKey'] as const)
      expect(rangeStepOf(press({ [held]: true }))).toBeNull();
  });

  test('the focus goes back to the chosen row it was last on, else to the first row shown', () => {
    const first = (): string => 'a';
    expect(rowToReturnTo('c', new Set(['b', 'c']), first)).toBe('c');
    expect(rowToReturnTo('d', new Set(['b', 'c']), first)).toBe('a');
    expect(rowToReturnTo(null, new Set(['b']), first)).toBe('a');
    expect(rowToReturnTo(null, new Set(), () => undefined)).toBeUndefined();
  });

  test('what is chosen counts only the rows still drawn, in their order', () => {
    const chosen = new Set(['d', 'gone', 'a']);
    expect([...chosenShown(chosen, ORDER)]).toEqual(['a', 'd']);
    // Nothing chosen: the same empty set, so a draw that chose nothing does not count as a change.
    const none = new Set<string>();
    expect(chosenShown(none, ORDER)).toBe(none);
  });
});
