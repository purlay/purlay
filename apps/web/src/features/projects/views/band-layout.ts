/**
 * Where everything stands on a Board of bands (`board-bands.ts`), worked out rather than read from the page, so only the cards in
 * sight are drawn however many there are. A card is as tall as its words, so its height is known once it was drawn; until then it
 * is guessed, and what stands on screen is held still when a guess is put right.
 */
import type { SnapshotItem } from '@purlay/types';
import type { BoardBand } from './board-bands';

export interface BandSizes {
  /** A band's head, the air over it too. */
  readonly head: number;
  /** The well's padding over and under its cards. */
  readonly pad: number;
  /** Between two cards. */
  readonly gap: number;
  /** A well that holds no card of its own height. */
  readonly empty: number;
}

interface BandPlace {
  /** Where its head starts, from the first band's. */
  readonly top: number;
  /** How tall its wells are; 0 folded. */
  readonly body: number;
  /** Each card's top in its well, by column. */
  readonly tops: readonly (readonly number[])[];
  /** Where one more card would start in each well. */
  readonly ends: readonly number[];
}

export interface BandLayout {
  readonly bands: readonly BandPlace[];
}

const NONE: readonly never[] = [];

export const layoutBands = (
  bands: readonly BoardBand[],
  open: readonly boolean[],
  heightOf: (card: SnapshotItem) => number,
  { head, pad, gap, empty }: BandSizes,
): BandLayout => {
  let top = 0;
  const places = bands.map((band): BandPlace => {
    let tallest = empty;
    const ends: number[] = [];
    const tops = !band.line.expanded
      ? NONE
      : band.cells.map((cards, column) => {
          let at = pad;
          if (open[column] !== true) {
            ends.push(at);
            return NONE;
          }
          const placed = cards.map((card) => {
            const here = at;
            at += heightOf(card) + gap;
            return here;
          });
          tallest = Math.max(tallest, cards.length === 0 ? 0 : at - gap + pad);
          ends.push(at);
          return placed;
        });
    const place = { top, body: band.line.expanded ? tallest : 0, tops, ends };
    top += head + place.body;
    return place;
  });
  return { bands: places };
};

/** The first of `tops` that is over `y`, or how many they are. */
const firstPast = (tops: readonly number[], y: number): number => {
  let low = 0;
  let high = tops.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((tops[middle] ?? 0) > y) high = middle;
    else low = middle + 1;
  }
  return low;
};

/** The cards of a well that stand between two heights of it, the one the first height cuts among them. */
export const drawnBetween = (
  tops: readonly number[],
  from: number,
  to: number,
): { readonly start: number; readonly end: number } => {
  const start = Math.max(0, firstPast(tops, from) - 1);
  return { start, end: Math.max(start, firstPast(tops, to)) };
};

/** The band whose head or wells are at a height, by its place among them. */
export const bandAt = ({ bands }: BandLayout, y: number): number =>
  Math.max(
    0,
    firstPast(
      bands.map((band) => band.top),
      y,
    ) - 1,
  );
