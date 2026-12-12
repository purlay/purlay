/**
 * A Board column's colours by its status's hue (D-392), in a module of their own: the Board's columns and the skeleton drawn
 * before the Board's code has come both read them.
 */
import type { Hue } from '../parts/pill';

/**
 * A column's colours by its hue: the head's band and hairline (the badge's in light, softer in dark, D-400), its words, the body's tint and hairline, and its
 * count's solid badge in the hue, its number white in light (D-400). Written out whole, so the stylesheet keeps every one.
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
    band: 'bg-pill-red-bg inset-ring inset-ring-column-edge-red',
    ink: 'text-pill-red-ink',
    tint: 'bg-board-tint-red',
    edge: 'border-column-edge-red',
    count: 'bg-solid-red-bg text-solid-red-ink',
  },
  amber: {
    band: 'bg-pill-amber-bg inset-ring inset-ring-column-edge-amber',
    ink: 'text-pill-amber-ink',
    tint: 'bg-board-tint-amber',
    edge: 'border-column-edge-amber',
    count: 'bg-solid-amber-bg text-solid-amber-ink',
  },
  green: {
    band: 'bg-pill-green-bg inset-ring inset-ring-column-edge-green',
    ink: 'text-pill-green-ink',
    tint: 'bg-board-tint-green',
    edge: 'border-column-edge-green',
    count: 'bg-solid-green-bg text-solid-green-ink',
  },
  blue: {
    band: 'bg-pill-blue-bg inset-ring inset-ring-column-edge-blue',
    ink: 'text-pill-blue-ink',
    tint: 'bg-board-tint-blue',
    edge: 'border-column-edge-blue',
    count: 'bg-solid-blue-bg text-solid-blue-ink',
  },
  violet: {
    band: 'bg-pill-violet-bg inset-ring inset-ring-column-edge-violet',
    ink: 'text-pill-violet-ink',
    tint: 'bg-board-tint-violet',
    edge: 'border-column-edge-violet',
    count: 'bg-solid-violet-bg text-solid-violet-ink',
  },
  neutral: {
    band: 'bg-pill-neutral-bg inset-ring inset-ring-column-edge-neutral',
    ink: 'text-pill-neutral-ink',
    tint: 'bg-board-tint-neutral',
    edge: 'border-column-edge-neutral',
    count: 'bg-solid-neutral-bg text-solid-neutral-ink',
  },
  teal: {
    band: 'bg-pill-teal-bg inset-ring inset-ring-column-edge-teal',
    ink: 'text-pill-teal-ink',
    tint: 'bg-board-tint-teal',
    edge: 'border-column-edge-teal',
    count: 'bg-solid-teal-bg text-solid-teal-ink',
  },
  pink: {
    band: 'bg-pill-pink-bg inset-ring inset-ring-column-edge-pink',
    ink: 'text-pill-pink-ink',
    tint: 'bg-board-tint-pink',
    edge: 'border-column-edge-pink',
    count: 'bg-solid-pink-bg text-solid-pink-ink',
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
