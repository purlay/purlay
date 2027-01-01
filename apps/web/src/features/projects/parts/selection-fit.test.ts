import { describe, expect, test } from 'bun:test';
import { ALL_SHOWN, fitSelection, sameFit, type SelectionMeasures } from './selection-fit';

/** The count 80, five actions of 100 of which the first two stay, "⋯" 30, the line 10 and Clear 30, 4 between them all. */
const measures = (room: number, over: Partial<SelectionMeasures> = {}): SelectionMeasures => ({
  room,
  sides: 16,
  gap: 4,
  count: 80,
  number: 10,
  actions: ['status', 'assignee', 'due', 'move', 'delete'].map((id, at) => ({
    id,
    width: 100,
    keeps: at < 2,
  })),
  more: 30,
  failure: null,
  wait: null,
  line: 10,
  clear: 30,
  ...over,
});

const shown = (m: SelectionMeasures): unknown => {
  const { folded, counted } = fitSelection(m);
  return { folded: [...folded], counted };
};

const ALL_FOLDED = ['delete', 'move', 'due', 'assignee', 'status'];

describe('how the bar for chosen rows fits its list (#2520)', () => {
  test('to the pixel everything stays on it, and a pixel less folds the last action', () => {
    // 80 + (500 + 16) + 10 + 30 + 12 = 648
    expect(shown(measures(648))).toEqual({ folded: [], counted: true });
    // Without Delete, with ⋯: 80 + (400 + 30 + 16) + 40 + 12 = 578
    expect(shown(measures(647))).toEqual({ folded: ['delete'], counted: true });
    expect(shown(measures(578))).toEqual({ folded: ['delete'], counted: true });
  });

  test('the rest leave from the end, what it keeps last, and then the count: ⋯ and Clear are always there', () => {
    expect(shown(measures(577))).toEqual({ folded: ['delete', 'move'], counted: true });
    // The two it keeps, with ⋯: 80 + (200 + 30 + 8) + 40 + 12 = 370
    expect(shown(measures(370))).toEqual({ folded: ['delete', 'move', 'due'], counted: true });
    expect(shown(measures(369))).toEqual({
      folded: ['delete', 'move', 'due', 'assignee'],
      counted: true,
    });
    // ⋯ alone, with the count: 80 + 30 + 40 + 12 = 162
    expect(shown(measures(162))).toEqual({ folded: ALL_FOLDED, counted: true });
    expect(shown(measures(161))).toEqual({ folded: ALL_FOLDED, counted: false });
    expect(shown(measures(10))).toEqual({ folded: ALL_FOLDED, counted: false });
  });

  const folding = (room: number, id: string, folds: 'first' | 'always'): unknown => {
    const base = measures(room);
    return shown({
      ...base,
      actions: base.actions.map((each) => (each.id === id ? { ...each, folds } : each)),
    });
  };

  test('one that folds first leaves before those after it, and stays on the bar where all fit', () => {
    expect(folding(648, 'due', 'first')).toEqual({ folded: [], counted: true });
    expect(folding(647, 'due', 'first')).toEqual({ folded: ['due'], counted: true });
    expect(folding(577, 'due', 'first')).toEqual({ folded: ['due', 'delete'], counted: true });
  });

  test('one that is always in “⋯” is there with all the room in the world, and “⋯” is measured', () => {
    // Without it, with ⋯: 578
    expect(folding(10_000, 'due', 'always')).toEqual({ folded: ['due'], counted: true });
    expect(folding(578, 'due', 'always')).toEqual({ folded: ['due'], counted: true });
    expect(folding(577, 'due', 'always')).toEqual({ folded: ['due', 'delete'], counted: true });
  });

  test('with something that could not be changed, the count gives way to it once every action that may leave has', () => {
    // 80 + (200 + 30 + 8) + 200 + 40 + 16 = 574
    expect(shown(measures(574, { failure: 200 }))).toEqual({
      folded: ['delete', 'move', 'due'],
      counted: true,
    });
    expect(shown(measures(573, { failure: 200 }))).toEqual({
      folded: ['delete', 'move', 'due'],
      counted: false,
    });
  });

  test('what could not be changed is the very last to go, after every action', () => {
    // ⋯ and what could not be changed: 30 + 200 + 40 + 12 = 282
    const fits = measures(282, { failure: 200 });
    expect(shown(fits)).toEqual({ folded: ALL_FOLDED, counted: false });
    expect(fitSelection(fits).told).toBe(true);
    expect(fitSelection(measures(281, { failure: 200 })).told).toBe(false);
  });

  test('in the least room a number stands for the words, up to the list’s very sides, and then nothing', () => {
    // The number, ⋯ and Clear: 10 + 30 + 30 + 8 = 78, less the 16 at the sides.
    expect(fitSelection(measures(62)).tight).toBe('number');
    expect(fitSelection(measures(61)).tight).toBe('bare');
    expect(fitSelection(measures(62, { failure: 200 })).tight).toBe('number');
    expect(fitSelection(measures(162)).tight).toBeNull();
  });

  test('a change on its way is said where the bar as it stands has the room, and folds nothing', () => {
    // 60 wider than the count, or than what could not be changed.
    expect(fitSelection(measures(708, { wait: 140 })).waits).toBe(true);
    const fit = fitSelection(measures(707, { wait: 140 }));
    expect(fit.waits).toBe(false);
    expect([...fit.folded]).toEqual([]);
    expect(fitSelection(measures(912, { failure: 200, wait: 260 })).waits).toBe(true);
    expect(fitSelection(measures(911, { failure: 200, wait: 260 })).waits).toBe(false);
    expect(fitSelection(measures(62, { wait: 0 })).waits).toBe(false);
  });

  test('two fits are the same by what they hold', () => {
    const fit = { ...ALL_SHOWN, folded: new Set(['move']) };
    expect(sameFit(fit, { ...fit, folded: new Set(['move']) })).toBe(true);
    expect(sameFit(fit, { ...fit, folded: new Set(['due']) })).toBe(false);
    expect(sameFit(fit, { ...fit, counted: false })).toBe(false);
    expect(sameFit(fit, { ...fit, told: false })).toBe(false);
    expect(sameFit(fit, { ...fit, tight: 'bare' })).toBe(false);
    expect(sameFit(fit, { ...fit, waits: false })).toBe(false);
  });
});
