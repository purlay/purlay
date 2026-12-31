/** A Board's bands (D-542, #2286) as arithmetic: whose cards stand in them, where an arrow goes, and where everything is drawn. */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { id, item } from '../testing/project-world';
import {
  bandsOf,
  cellsWalked,
  placeIn,
  stepFromCard,
  stepFromHead,
  type BoardBand,
} from './board-bands';
import { bandAt, drawnBetween, layoutBands } from './band-layout';
import type { DrawnGroup } from './group-lines';

const cards = (...numbers: number[]): SnapshotItem[] => numbers.map((n) => item(n));
const group = (fold: string, items: readonly SnapshotItem[]): DrawnGroup => ({
  id: fold,
  items,
  line: {
    kind: 'group',
    key: `group:${fold}`,
    fold,
    level: 1,
    title: fold,
    count: items.length,
    hue: 'neutral',
    mark: null,
  },
});
const NONE_FOLDED: ReadonlySet<string> = new Set();

// Two columns: A holds 1, 2 and 3; B holds 4 and 5. Ada has 1, 3 and 4, Berk 2, nobody 5.
const [one, two, three, four, five] = cards(1, 2, 3, 4, 5) as [
  SnapshotItem,
  SnapshotItem,
  SnapshotItem,
  SnapshotItem,
  SnapshotItem,
];
const COLUMNS = [
  [three, one, two],
  [four, five],
];
const GROUPS = [group('ada', [one, three, four]), group('berk', [two]), group('nobody', [five])];
const dealt = (folded = NONE_FOLDED, was: readonly BoardBand[] = []): readonly BoardBand[] =>
  bandsOf(GROUPS, COLUMNS, folded, was);
const idsOf = (band: BoardBand | undefined): string[][] =>
  (band?.cells ?? []).map((cell) => cell.map((card) => card.id));

describe('the bands', () => {
  test('hold each column’s cards that are their group’s, in the column’s order, with a cell for a column of none', () => {
    const bands = dealt();
    expect(bands.map((band) => band.line.fold)).toEqual(['ada', 'berk', 'nobody']);
    expect(idsOf(bands[0])).toEqual([[id(3), id(1)], [id(4)]]);
    expect(idsOf(bands[1])).toEqual([[id(2)], []]);
    expect(idsOf(bands[2])).toEqual([[], [id(5)]]);
  });

  test('a band and a cell that nothing changed in stay the same objects; the changed one alone is new', () => {
    const before = dealt();
    const after = bandsOf(
      GROUPS,
      [
        [three, one, item(2, { title: 'Yeni' })],
        [four, five],
      ],
      NONE_FOLDED,
      before,
    );
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[1]?.cells[1]).toBe(before[1]?.cells[1] ?? []);
    expect(after[2]).toBe(before[2]);
  });

  test('a folded band keeps its cards and is walked past; so is a folded column', () => {
    const bands = dealt(new Set(['ada']));
    expect(bands[0]?.line.expanded).toBe(false);
    expect(placeIn(bands, id(1))).toEqual({ band: 0, column: 0, index: 1 });
    expect(cellsWalked(bands, [true, true]).flat()).toEqual([two, five]);
    expect(cellsWalked(dealt(), [false, true]).flat()).toEqual([four, five]);
    expect(placeIn(bands, id(9))).toBeUndefined();
  });
});

describe('the arrows', () => {
  const OPEN = [true, true];
  const step = (n: number, key: string, bands = dealt(), open = OPEN): unknown => {
    const at = placeIn(bands, id(n));
    if (at === undefined) throw new Error(`no place for ${String(n)}`);
    return stepFromCard(bands, open, at, key);
  };
  const card = (n: number): unknown => ({ kind: 'card', itemId: id(n) });
  const head = (fold: string): unknown => ({ kind: 'head', fold });

  test('up and down walk the cell, then the heads at its two ends, and stop at the last', () => {
    expect(step(3, 'ArrowDown')).toEqual(card(1));
    expect(step(1, 'ArrowUp')).toEqual(card(3));
    expect(step(3, 'ArrowUp')).toEqual(head('ada'));
    expect(step(1, 'ArrowDown')).toEqual(head('berk'));
    expect(step(5, 'ArrowDown')).toBeNull();
  });

  test('left and right stay in the band, past a folded column and an empty cell', () => {
    expect(step(1, 'ArrowRight')).toEqual(card(4));
    expect(step(2, 'ArrowRight')).toBeNull();
    expect(step(1, 'ArrowRight', dealt(), [true, false])).toBeNull();
    expect(step(4, 'ArrowLeft')).toEqual(card(3));
  });

  test('from a head: into its band in the column last stood in, else its first with a card; past a folded one', () => {
    const bands = dealt();
    expect(stepFromHead(bands, OPEN, 0, 1, 'ArrowDown')).toEqual(card(4) as never);
    expect(stepFromHead(bands, OPEN, 1, 1, 'ArrowDown')).toEqual(card(2) as never);
    expect(stepFromHead(bands, OPEN, 1, 0, 'ArrowUp')).toEqual(card(1) as never);
    expect(stepFromHead(bands, OPEN, 0, 0, 'ArrowUp')).toBeNull();
    const folded = dealt(new Set(['ada', 'berk']));
    expect(stepFromHead(folded, OPEN, 0, 0, 'ArrowDown')).toEqual(head('berk') as never);
    expect(stepFromHead(folded, OPEN, 1, 0, 'ArrowUp')).toEqual(head('ada') as never);
  });
});

describe('where they are drawn', () => {
  const SIZES = { head: 56, pad: 8, gap: 6, empty: 36 };
  const layout = (folded = NONE_FOLDED, open = [true, true]): ReturnType<typeof layoutBands> =>
    layoutBands(dealt(folded), open, () => 100, SIZES);

  test('a band is as tall as its fullest well, one of no open card as an empty well, and folded as its head', () => {
    const { bands } = layout();
    expect(bands.map((band) => band.top)).toEqual([0, 56 + 222, 2 * 56 + 222 + 116]);
    expect(bands[0]).toEqual({ top: 0, body: 222, tops: [[8, 114], [8]], ends: [220, 114] });
    expect(bands.map((band) => band.body)).toEqual([222, 116, 116]);
    expect(layout(new Set(['ada'])).bands[1]?.top).toBe(56);
    expect(layout(NONE_FOLDED, [false, true]).bands[1]?.body).toBe(SIZES.empty);
  });

  test('the cards in sight are those between two heights, the one the first cuts among them', () => {
    const tops = [8, 114, 220, 326];
    expect(drawnBetween(tops, 120, 230)).toEqual({ start: 1, end: 3 });
    expect(drawnBetween(tops, -500, 0)).toEqual({ start: 0, end: 0 });
    expect(drawnBetween(tops, 900, 1200)).toEqual({ start: 3, end: 4 });
    expect(drawnBetween([], 0, 100)).toEqual({ start: 0, end: 0 });
    expect(bandAt(layout(), 300)).toBe(1);
    expect(bandAt(layout(), 0)).toBe(0);
  });
});
