import { describe, expect, test } from 'bun:test';
import { fitSelection, sameFit, type SelectionMeasures } from './selection-fit';

/** The count 80, five actions of 100 of which the first two stay, "⋯" 30, the line 10 and Clear 30, 4 between them all. */
const measures = (room: number, over: Partial<SelectionMeasures> = {}): SelectionMeasures => ({
  room,
  gap: 4,
  count: 80,
  actions: ['status', 'assignee', 'due', 'move', 'delete'].map((id, at) => ({
    id,
    width: 100,
    keeps: at < 2,
  })),
  more: 30,
  failure: null,
  end: [10, 30],
  ...over,
});

const shown = (m: SelectionMeasures): unknown => {
  const { folded, counted } = fitSelection(m);
  return { folded: [...folded], counted };
};

describe('how the bar for chosen rows fits its list (#2520)', () => {
  test('to the pixel everything stays on it, and a pixel less folds the last action', () => {
    // 80 + (500 + 16) + 10 + 30 + 12 = 648
    expect(shown(measures(648))).toEqual({ folded: [], counted: true });
    // Without Delete, with ⋯: 80 + (400 + 30 + 16) + 40 + 12 = 578
    expect(shown(measures(647))).toEqual({ folded: ['delete'], counted: true });
    expect(shown(measures(578))).toEqual({ folded: ['delete'], counted: true });
  });

  test('the rest leave from the end, and what it keeps stays however narrow it is', () => {
    expect(shown(measures(577))).toEqual({ folded: ['delete', 'move'], counted: true });
    expect(shown(measures(10))).toEqual({ folded: ['delete', 'move', 'due'], counted: true });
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

  test('two fits are the same by what they hold', () => {
    const fit = { folded: new Set(['move']), counted: true };
    expect(sameFit(fit, { folded: new Set(['move']), counted: true })).toBe(true);
    expect(sameFit(fit, { folded: new Set(['due']), counted: true })).toBe(false);
    expect(sameFit(fit, { folded: new Set(['move']), counted: false })).toBe(false);
  });
});
