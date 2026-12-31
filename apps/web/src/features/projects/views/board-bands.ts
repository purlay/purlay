/**
 * A Board cut across its columns (D-542, #2286): a band per group of the second grouping, in the List's groups and under the
 * List's group heads, and in each band a cell per column, holding the column's cards that are the band's, in the column's order.
 *
 * "Lanes" are the Board's columns in this code and in the address (D-464), so what runs across them is a band.
 */
import type { SnapshotItem } from '@purlay/types';
import type { DrawnGroup, GroupLine } from './group-lines';

type Cards = readonly SnapshotItem[];

export interface BoardBand {
  /** What its cards share, by the grouping's key; `null` for the band of none. */
  readonly id: string | null;
  /** Its head, as a List's group has it, folded or not. */
  readonly line: GroupLine;
  /** Its cards in each column the Board draws, one entry a column, in the columns' order. */
  readonly cells: readonly Cards[];
}

/** The place of a card on a Board of bands: its band among them, its column among those drawn and its place in the cell. */
export interface CellPlace {
  readonly band: number;
  readonly column: number;
  readonly index: number;
}

const NO_CARDS: Cards = [];

const sameCards = (a: Cards, b: Cards): boolean =>
  a.length === b.length && a.every((card, at) => card === b[at]);

/**
 * The bands of `groups`, each column's cards dealt out to them in the column's order. A cell that holds what it held is the same
 * object as in `was`, and so is a band none of whose cells or words changed: neither is drawn again for a neighbour's change.
 */
export const bandsOf = (
  groups: readonly DrawnGroup[],
  columns: readonly Cards[],
  folded: ReadonlySet<string>,
  was: readonly BoardBand[],
): readonly BoardBand[] => {
  const groupOf = new Map<string, number>();
  groups.forEach((group, at) => {
    for (const item of group.items) groupOf.set(item.id, at);
  });
  const dealt = groups.map(() => columns.map((): SnapshotItem[] => []));
  columns.forEach((cards, column) => {
    for (const card of cards) dealt[groupOf.get(card.id) ?? -1]?.[column]?.push(card);
  });
  const before = new Map(was.map((band) => [band.line.fold, band]));
  return groups.map((group, at): BoardBand => {
    const held = before.get(group.line.fold);
    const cells = (dealt[at] ?? []).map((cards, column) => {
      const last = held?.cells[column];
      return last !== undefined && sameCards(last, cards) ? last : cards;
    });
    const expanded = !folded.has(group.line.fold);
    const line: GroupLine = { ...group.line, expanded };
    const kept =
      held?.line.expanded === expanded &&
      held.cells.length === cells.length &&
      held.cells.every((cards, column) => cards === cells[column]) &&
      JSON.stringify(held.line) === JSON.stringify(line);
    return kept ? held : { id: group.id, line, cells };
  });
};

/** The cells a person walks and chooses in, band by band and each from its first column: those of the open bands and columns. */
export const cellsWalked = (
  bands: readonly BoardBand[],
  open: readonly boolean[],
): readonly Cards[] =>
  bands.flatMap((band) =>
    band.line.expanded ? band.cells.filter((_, column) => open[column]) : [],
  );

/**
 * Where a card stands, in a folded band or column too; none for one in no column drawn. Looked for when asked, one card at a time:
 * a place kept for each of thousands would be made anew at every change.
 */
export const placeIn = (bands: readonly BoardBand[], itemId: string): CellPlace | undefined => {
  for (const [band, { cells }] of bands.entries())
    for (const [column, cards] of cells.entries()) {
      const index = cards.findIndex((card) => card.id === itemId);
      if (index !== -1) return { band, column, index };
    }
  return undefined;
};

/** What an arrow goes to: a card, or a band's head by its fold's key. */
export type BandStop =
  | { readonly kind: 'card'; readonly itemId: string }
  | { readonly kind: 'head'; readonly fold: string };

const cardAt = (cards: Cards, index: number): BandStop | null => {
  const card = cards[Math.min(index, cards.length - 1)];
  return card === undefined ? null : { kind: 'card', itemId: card.id };
};

const headOf = (band: BoardBand | undefined): BandStop | null =>
  band === undefined ? null : { kind: 'head', fold: band.line.fold };

/**
 * Where an arrow goes from a card. ↑ and ↓ walk its cell, then its band's head and the next band's, so a folded band is on the way
 * and no head needs a tab stop of its own; ← and → go to the nearest open column of its band that has a card.
 */
export const stepFromCard = (
  bands: readonly BoardBand[],
  open: readonly boolean[],
  at: CellPlace,
  key: string,
): BandStop | null => {
  const band = bands[at.band];
  if (band === undefined) return null;
  const cell = band.cells[at.column] ?? NO_CARDS;
  if (key === 'ArrowUp') return at.index === 0 ? headOf(band) : cardAt(cell, at.index - 1);
  if (key === 'ArrowDown')
    return at.index + 1 < cell.length ? cardAt(cell, at.index + 1) : headOf(bands[at.band + 1]);
  const by = key === 'ArrowRight' ? 1 : -1;
  for (let to = at.column + by; to >= 0 && to < band.cells.length; to += by) {
    const cards = band.cells[to] ?? NO_CARDS;
    if (open[to] === true && cards.length > 0) return cardAt(cards, at.index);
  }
  return null;
};

/**
 * Where ↑ and ↓ go from a band's head: into the band's cards, in the column the person last stood in where it has one there, else
 * its first; past a folded band, to the head after it. ↑ goes to the last card of the band above.
 */
export const stepFromHead = (
  bands: readonly BoardBand[],
  open: readonly boolean[],
  at: number,
  column: number,
  key: 'ArrowUp' | 'ArrowDown',
): BandStop | null => {
  const down = key === 'ArrowDown';
  const into = bands[down ? at : at - 1];
  if (into === undefined) return null;
  if (into.line.expanded) {
    const cells = into.cells.map((cards, each) => (open[each] === true ? cards : NO_CARDS));
    const cards = cells[column]?.length ? cells[column] : cells.find((each) => each.length > 0);
    if (cards !== undefined) return cardAt(cards, down ? 0 : cards.length - 1);
  }
  return headOf(down ? bands[at + 1] : into);
};
