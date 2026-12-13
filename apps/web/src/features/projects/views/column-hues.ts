/**
 * A Board column's colours by its status's hue, in a module of their own: the Board's columns and the skeleton drawn before
 * the Board's code has come both read them. The column is calm on the page (D-402, amending D-392): the hue is the 2px line
 * under its head and its count's solid badge (D-400); its body takes the hue's tint only while a card is carried over it.
 */
import type { Hue } from '../parts/pill';

/** A column's colours by its hue. Written out whole, so the stylesheet keeps every one. */
export const COLUMN_HUE: Readonly<
  Record<
    Hue,
    {
      /** The head's 2px line (the `after` of the head or of the folded strip), in the hue's dot. */
      readonly line: string;
      /** The body's ground while it is the drop target. */
      readonly drop: string;
      /** The count's solid badge: a deep tone with a white number in light, a light one with a dark number in dark (D-400). */
      readonly count: string;
    }
  >
> = {
  red: {
    line: 'after:bg-pill-red-dot',
    drop: 'bg-board-tint-red',
    count: 'bg-solid-red-bg text-solid-red-ink',
  },
  amber: {
    line: 'after:bg-pill-amber-dot',
    drop: 'bg-board-tint-amber',
    count: 'bg-solid-amber-bg text-solid-amber-ink',
  },
  green: {
    line: 'after:bg-pill-green-dot',
    drop: 'bg-board-tint-green',
    count: 'bg-solid-green-bg text-solid-green-ink',
  },
  blue: {
    line: 'after:bg-pill-blue-dot',
    drop: 'bg-board-tint-blue',
    count: 'bg-solid-blue-bg text-solid-blue-ink',
  },
  violet: {
    line: 'after:bg-pill-violet-dot',
    drop: 'bg-board-tint-violet',
    count: 'bg-solid-violet-bg text-solid-violet-ink',
  },
  neutral: {
    line: 'after:bg-pill-neutral-dot',
    drop: 'bg-board-tint-neutral',
    count: 'bg-solid-neutral-bg text-solid-neutral-ink',
  },
  teal: {
    line: 'after:bg-pill-teal-dot',
    drop: 'bg-board-tint-teal',
    count: 'bg-solid-teal-bg text-solid-teal-ink',
  },
  pink: {
    line: 'after:bg-pill-pink-dot',
    drop: 'bg-board-tint-pink',
    count: 'bg-solid-pink-bg text-solid-pink-ink',
  },
};

/**
 * A column head's frame (approved Board design, option C; D-402): no band, 8 at the sides so its name and buttons sit on the
 * cards' edges, 12 below, then the hue's 2px line along its foot; a first line as tall as its buttons (44 to the touch on a
 * phone), then a 16px line of what needs an eye. The Board's skeleton draws the same frame, so nothing moves when the cards
 * arrive.
 */
export const COLUMN_HEAD = {
  /** No side padding: the head's mark and name start where the page's text does (D-405). */
  frame:
    'relative mb-1 flex flex-col gap-2 pb-3 after:absolute after:inset-x-0 after:bottom-0 after:h-0-5 after:rounded-pill',
  first: 'flex h-7 items-center gap-2 max-phone:h-11',
  second: 'flex h-4 min-w-0 items-center gap-3',
  /** The work-in-progress meter's line (D-396), held under every head where a column has a limit. */
  third: 'flex h-4 min-w-0 items-center gap-2',
} as const;

/** The ring a column wears while it is the drop target: inside its edge, so the board's scroller never clips it. */
export const COLUMN_DROP_RING = 'outline-focus -outline-offset-focus outline-drop-edge';
