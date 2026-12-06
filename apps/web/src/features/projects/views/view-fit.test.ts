import { describe, expect, test } from 'bun:test';
import { fitBar, type BarMeasures } from './view-fit';

const measures = (width: number, over: Partial<BarMeasures> = {}): BarMeasures => ({
  width,
  gap: 0,
  standard: [
    { id: 'list', full: 60, compact: 32 },
    { id: 'board', full: 70, compact: 32 },
  ],
  saved: [
    { id: 'a', full: 100 },
    { id: 'b', full: 100 },
    { id: 'c', full: 100 },
  ],
  currentId: 'list',
  option: 22,
  divider: 13,
  more: 80,
  add: 28,
  cluster: null,
  ...over,
});

const shown = (fit: ReturnType<typeof fitBar>): unknown => ({
  hidden: [...fit.hidden],
  compact: [...fit.compact],
  tight: fit.tight,
});

describe('how the bar fits its views (views spec §2, labels first)', () => {
  test('everything fits: nothing hidden, nothing cut', () => {
    // 60 + 22 + 70 + 13 + 300 + 28 = 493
    expect(shown(fitBar(measures(493)))).toEqual({ hidden: [], compact: [], tight: false });
  });

  test('short of room the Modified cluster tightens first', () => {
    const cluster = { full: 200, tight: 120 };
    expect(shown(fitBar(measures(613, { cluster })))).toEqual({
      hidden: [],
      compact: [],
      tight: true,
    });
  });

  test('then saved views leave from the end into N more, the current one staying', () => {
    // Without c: 60 + 22 + 70 + 13 + 200 + 80 (more) + 28 = 473.
    expect(shown(fitBar(measures(480)))).toEqual({ hidden: ['c'], compact: [], tight: false });
    const onA = fitBar(measures(380, { currentId: 'a', option: 22 }));
    // a stays; b and c go: 60 + 70 + 13 + 100 + 22 + 80 + 28 = 373.
    expect(shown(onA)).toEqual({ hidden: ['c', 'b'], compact: [], tight: false });
  });

  test('only then do standard views that are not current show their icon, from the end', () => {
    // No saved view left but none current: 60 + 22 + 70 + 80 + 28 = 260; Board compact: 222.
    expect(shown(fitBar(measures(230)))).toEqual({
      hidden: ['c', 'b', 'a'],
      compact: ['board'],
      tight: false,
    });
  });

  test('on a very narrow bar standard views leave too; the current one never does', () => {
    const fit = fitBar(measures(150));
    expect(fit.hidden.has('list')).toBe(false);
    expect(fit.hidden.has('board')).toBe(true);
  });

  test('no saved view: no divider, no more, and the standard views fit as they are', () => {
    expect(shown(fitBar(measures(180, { saved: [] })))).toEqual({
      hidden: [],
      compact: [],
      tight: false,
    });
  });
});
