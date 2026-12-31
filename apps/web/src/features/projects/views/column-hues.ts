/**
 * A Board column's colours by its status's hue, in a module of their own: the Board's columns and the skeleton drawn before
 * the Board's code has come both read them. A column is a neutral well on the page (D-418, amending D-402): the hue is its
 * head's pill, as the List's group heads draw it, and its count's solid badge (D-400); the well takes the hue's tint only while
 * a card is carried over it.
 */
import type { Hue } from '../parts/pill';

/** A column's colours by its hue. Written out whole, so the stylesheet keeps every one. */
export const COLUMN_HUE: Readonly<
  Record<
    Hue,
    {
      /** The well's ground while it is the drop target; in light a neutral column's is its well's own, its ring the target. */
      readonly drop: string;
      /** The count's solid badge: a deep tone with a white number in light, a light one with a dark number in dark (D-400). */
      readonly count: string;
    }
  >
> = {
  red: {
    drop: 'bg-board-tint-red',
    count: 'bg-solid-red-bg text-solid-red-ink',
  },
  amber: {
    drop: 'bg-board-tint-amber',
    count: 'bg-solid-amber-bg text-solid-amber-ink',
  },
  green: {
    drop: 'bg-board-tint-green',
    count: 'bg-solid-green-bg text-solid-green-ink',
  },
  blue: {
    drop: 'bg-board-tint-blue',
    count: 'bg-solid-blue-bg text-solid-blue-ink',
  },
  violet: {
    drop: 'bg-board-tint-violet',
    count: 'bg-solid-violet-bg text-solid-violet-ink',
  },
  neutral: {
    drop: 'bg-board-tint-neutral',
    count: 'bg-solid-neutral-bg text-solid-neutral-ink',
  },
  teal: {
    drop: 'bg-board-tint-teal',
    count: 'bg-solid-teal-bg text-solid-teal-ink',
  },
  pink: {
    drop: 'bg-board-tint-pink',
    count: 'bg-solid-pink-bg text-solid-pink-ink',
  },
};

/**
 * A column's well (D-418, amending D-402): its own ground (`COLUMN_GROUND`) inside the List rows' quieter hairline
 * (`table-divider`), so a column is a lane on the page and its cards, each in the firmer `edge-container`, are what the eye
 * meets first: in light the List head's near-white, in dark the page itself (D-463), a card a raised surface's step off it in
 * every theme (`pairs.ts` holds the well, the card, the words and the rings on it). 16 round, 8 inside, so a card's 8 round
 * sits concentric in it. The folded strip and the skeleton wear the same well.
 */
export const COLUMN_WELL = 'rounded-3xl inset-ring inset-ring-table-divider';

/** How wide an open column is, its head and its wells alike: 240 to 320, and one width on a phone, where the columns snap. */
export const COLUMN_WIDTH =
  'max-w-board-column-max min-w-board-column flex-1 shrink-0 max-phone:w-board-column-narrow max-phone:max-w-none max-phone:min-w-0 max-phone:flex-none';

/**
 * The well's ground at rest, the Board's own token (`board-well`, D-463): nothing else reads it. A drop target's is its hue's
 * tint instead (`COLUMN_HUE[hue].drop`), never both on one element; in light every tint stands darker than the near-white
 * well, in dark a hair above the well that is the page.
 */
export const COLUMN_GROUND = 'bg-board-well';

/**
 * A column head's frame, inside the well (D-418): a first line as tall as its buttons (44 to the touch on a phone) with the
 * status's pill, then a 16px line of what needs an eye, held when empty so every column's cards start at one height. The
 * Board's skeleton draws the same frame, so nothing moves when the cards arrive.
 */
export const COLUMN_HEAD = {
  frame: 'flex flex-col gap-1 pb-2',
  first: 'flex h-7 items-center gap-2 max-phone:h-11',
  second: 'flex h-4 min-w-0 items-center gap-3 pl-2',
  /** The work-in-progress meter's line (D-396), held under every head where a column has a limit. */
  third: 'flex h-4 min-w-0 items-center gap-2 pl-2',
} as const;

/**
 * The ring a column wears while it is the drop target: inside its edge, so the board's scroller never clips it. Opaque
 * `work-focus`, not the translucent `drop-edge` (about 1.9:1 on a well): the tints stand only a step off the well, so the
 * ring says where the card goes and holds 3:1 on every tint (D-418, D-463).
 */
export const COLUMN_DROP_RING = 'outline-focus -outline-offset-focus outline-work-focus';
