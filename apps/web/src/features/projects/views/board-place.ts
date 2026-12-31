/**
 * Which place of the Board the pointer is over. A place is where a card can stand, a column now, known here by its key alone:
 * its box and its cards are asked of whoever draws it, so places cut a second way (a lane across the columns) are more keys,
 * told apart by their height as well as across.
 */
import type { SnapshotItem } from '@purlay/types';

export interface BoardPlaces {
  /** The board's sideways scroller. */
  readonly board: React.RefObject<HTMLElement | null>;
  /** The places as drawn, by key. */
  readonly places: React.RefObject<ReadonlyMap<string, HTMLElement>>;
  /** The cards as drawn, by item. */
  readonly cards: React.RefObject<ReadonlyMap<string, HTMLElement>>;
  /** A place's cards, in the order they are drawn: on a Board of bands, those of the band given. */
  readonly cardsIn: (place: string, band: string | null) => readonly SnapshotItem[];
  /** What the places are cut across by (D-542); none on a Board that nothing cuts. */
  readonly bands: BandPlaces | null;
}

/** The bands of a Board cut across, as drawn. */
interface BandPlaces {
  /** Each by its key, from the top down. */
  readonly drawn: () => readonly (readonly [string, HTMLElement])[];
  /** What is held over them at the top of the board, the columns' heads. */
  readonly held: () => HTMLElement | null;
}

export interface PlaceUnder {
  /** The place's key, null over none. */
  readonly over: string | null;
  /** The place among its cards the carried one would take. */
  readonly at: number;
  /** The key of the band under the pointer; null over no place, and on a Board that nothing cuts. */
  readonly band: string | null;
}

/**
 * The board's own padding at its sides, where scrolling to an end leads, stands for the column against it: a pointer there
 * is read just inside the padding. Anywhere else is read where it is.
 */
const besideThePadding = (element: HTMLElement | null, x: number, y: number): number => {
  if (element === null) return x;
  const box = element.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return x;
  const style = getComputedStyle(element);
  // A pixel inside, so a column edge a fraction short of the padding's still counts.
  const first = box.left + (parseFloat(style.paddingLeft) || 0) + 1;
  const last = box.right - (parseFloat(style.paddingRight) || 0) - 1;
  return Math.min(Math.max(x, first), last);
};

/**
 * The band at a height. A pointer over the columns' heads, or past the board's foot, is read just inside: a card let go there goes
 * to the band in sight there, never to one scrolled out of it.
 */
const bandUnder = (
  y: number,
  board: HTMLElement | null,
  { drawn, held }: BandPlaces,
): string | null => {
  const bands = drawn();
  const box = board?.getBoundingClientRect();
  const top = held()?.getBoundingClientRect().bottom ?? box?.top ?? y;
  const inside = Math.max(top + 1, Math.min(y, (box?.bottom ?? y) - 1));
  const under = bands.findLast(([, element]) => element.getBoundingClientRect().top <= inside);
  return (under ?? bands[0])?.[0] ?? null;
};

/** The place under the pointer, and where among its cards the one carried (`itemId`) would go. */
export const placeUnder = (
  { x, y }: { readonly x: number; readonly y: number },
  { board, places, cards, cardsIn, bands }: BoardPlaces,
  itemId: string,
): PlaceUnder => {
  // Every box read before any card's, as they stand at one moment.
  const drawn = [...places.current].map(
    ([place, element]) => [place, element.getBoundingClientRect()] as const,
  );
  const across = besideThePadding(board.current, x, y);
  // A column is over the pointer at any height: a card let go under its last one is still its.
  const under = drawn.find(([, box]) => across >= box.left && across <= box.right);
  if (under === undefined) return { over: null, band: null, at: 0 };
  const [over] = under;
  const band = bands === null ? null : bandUnder(y, board.current, bands);
  const others = cardsIn(over, band).filter((card) => card.id !== itemId);
  const at = others.findIndex((card) => {
    const box = cards.current.get(card.id)?.getBoundingClientRect();
    return box !== undefined && y < box.top + box.height / 2;
  });
  return { over, band, at: at === -1 ? others.length : at };
};
