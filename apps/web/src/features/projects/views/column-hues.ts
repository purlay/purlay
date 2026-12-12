/**
 * A Board column's colours by its status's hue (D-392), in a module of their own: the Board's columns and the skeleton drawn
 * before the Board's code has come both read them.
 */
import type { Hue } from '../parts/pill';

/**
 * A column's colours by its hue: the head's band and hairline (the badge's), its words, the body's tint and hairline, and its
 * count's words and edge on the white badge. Written out whole, so the stylesheet keeps every one.
 */
export const COLUMN_HUE: Readonly<
  Record<
    Hue,
    {
      readonly band: string;
      readonly ink: string;
      readonly tint: string;
      readonly edge: string;
      readonly count: string;
    }
  >
> = {
  red: {
    band: 'bg-pill-red-bg inset-ring inset-ring-pill-red-edge',
    ink: 'text-pill-red-ink',
    tint: 'bg-board-tint-red',
    edge: 'border-pill-red-edge',
    count: 'text-pill-red-ink inset-ring-pill-red-edge',
  },
  amber: {
    band: 'bg-pill-amber-bg inset-ring inset-ring-pill-amber-edge',
    ink: 'text-pill-amber-ink',
    tint: 'bg-board-tint-amber',
    edge: 'border-pill-amber-edge',
    count: 'text-pill-amber-ink inset-ring-pill-amber-edge',
  },
  green: {
    band: 'bg-pill-green-bg inset-ring inset-ring-pill-green-edge',
    ink: 'text-pill-green-ink',
    tint: 'bg-board-tint-green',
    edge: 'border-pill-green-edge',
    count: 'text-pill-green-ink inset-ring-pill-green-edge',
  },
  blue: {
    band: 'bg-pill-blue-bg inset-ring inset-ring-pill-blue-edge',
    ink: 'text-pill-blue-ink',
    tint: 'bg-board-tint-blue',
    edge: 'border-pill-blue-edge',
    count: 'text-pill-blue-ink inset-ring-pill-blue-edge',
  },
  violet: {
    band: 'bg-pill-violet-bg inset-ring inset-ring-pill-violet-edge',
    ink: 'text-pill-violet-ink',
    tint: 'bg-board-tint-violet',
    edge: 'border-pill-violet-edge',
    count: 'text-pill-violet-ink inset-ring-pill-violet-edge',
  },
  neutral: {
    band: 'bg-pill-neutral-bg inset-ring inset-ring-pill-neutral-edge',
    ink: 'text-pill-neutral-ink',
    tint: 'bg-board-tint-neutral',
    edge: 'border-pill-neutral-edge',
    count: 'text-pill-neutral-ink inset-ring-pill-neutral-edge',
  },
  teal: {
    band: 'bg-pill-teal-bg inset-ring inset-ring-pill-teal-edge',
    ink: 'text-pill-teal-ink',
    tint: 'bg-board-tint-teal',
    edge: 'border-pill-teal-edge',
    count: 'text-pill-teal-ink inset-ring-pill-teal-edge',
  },
  pink: {
    band: 'bg-pill-pink-bg inset-ring inset-ring-pill-pink-edge',
    ink: 'text-pill-pink-ink',
    tint: 'bg-board-tint-pink',
    edge: 'border-pill-pink-edge',
    count: 'text-pill-pink-ink inset-ring-pill-pink-edge',
  },
};

/**
 * A column head's frame (approved design, variant A): 8 above, 12 below and at the left, 8 at the right; a first line as tall
 * as its buttons (44 to the touch on a phone), 8 below it, then a 16px line of what needs an eye. The Board's skeleton draws
 * the same frame, so nothing moves when the cards arrive.
 */
export const COLUMN_HEAD = {
  frame: 'flex flex-col gap-2 rounded-3xl rounded-b-none pt-2 pr-2 pb-3 pl-3',
  first: 'flex h-7 items-center gap-2 max-phone:h-11',
  second: 'flex h-4 min-w-0 items-center gap-3',
  /** The work-in-progress meter's line (D-396), held under every head where a column has a limit. */
  third: 'flex h-4 min-w-0 items-center gap-2',
} as const;
