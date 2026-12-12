/**
 * A Timeline bar's colours by its status's hue (design 2026-12-12, D-398): the pill's tint inside, an edge of the hue's dot —
 * green's and amber's a step darker in the light theme (`bar-edge-*`), as their dots do not hold on white — and the same colour
 * for its progress line and a milestone's outline. Written out whole so Tailwind builds every class.
 */
import type { Hue } from '../parts/pill';

export type BarHue = Hue;

export interface BarLook {
  /** The bar's and the milestone's fill. */
  readonly tint: string;
  /** The bar's 1px edge. */
  readonly edge: string;
  /** The progress line and a milestone's outline, in the edge's colour. */
  readonly fill: string;
  /** A status glyph drawn in the edge's colour. */
  readonly glyph: string;
  /** A done glyph's tick on a bar: the tint, so it reads as cut out of the disc. */
  readonly tick: string;
  /** A milestone's diamond: the tint inside, the edge's colour around it. */
  readonly diamond: string;
}

export const BAR_LOOK: Readonly<Record<BarHue, BarLook>> = {
  neutral: {
    tint: 'bg-pill-neutral-bg text-pill-neutral-ink',
    edge: 'border-pill-neutral-dot',
    fill: 'bg-pill-neutral-dot',
    glyph: 'text-pill-neutral-dot',
    tick: 'stroke-pill-neutral-bg',
    diamond: 'fill-pill-neutral-bg stroke-pill-neutral-dot',
  },
  blue: {
    tint: 'bg-pill-blue-bg text-pill-blue-ink',
    edge: 'border-pill-blue-dot',
    fill: 'bg-pill-blue-dot',
    glyph: 'text-pill-blue-dot',
    tick: 'stroke-pill-blue-bg',
    diamond: 'fill-pill-blue-bg stroke-pill-blue-dot',
  },
  violet: {
    tint: 'bg-pill-violet-bg text-pill-violet-ink',
    edge: 'border-pill-violet-dot',
    fill: 'bg-pill-violet-dot',
    glyph: 'text-pill-violet-dot',
    tick: 'stroke-pill-violet-bg',
    diamond: 'fill-pill-violet-bg stroke-pill-violet-dot',
  },
  green: {
    tint: 'bg-pill-green-bg text-pill-green-ink',
    edge: 'border-bar-edge-green',
    fill: 'bg-bar-edge-green',
    glyph: 'text-bar-edge-green',
    tick: 'stroke-pill-green-bg',
    diamond: 'fill-pill-green-bg stroke-bar-edge-green',
  },
  amber: {
    tint: 'bg-pill-amber-bg text-pill-amber-ink',
    edge: 'border-bar-edge-amber',
    fill: 'bg-bar-edge-amber',
    glyph: 'text-bar-edge-amber',
    tick: 'stroke-pill-amber-bg',
    diamond: 'fill-pill-amber-bg stroke-bar-edge-amber',
  },
  red: {
    tint: 'bg-pill-red-bg text-pill-red-ink',
    edge: 'border-pill-red-dot',
    fill: 'bg-pill-red-dot',
    glyph: 'text-pill-red-dot',
    tick: 'stroke-pill-red-bg',
    diamond: 'fill-pill-red-bg stroke-pill-red-dot',
  },
  teal: {
    tint: 'bg-pill-teal-bg text-pill-teal-ink',
    edge: 'border-pill-teal-dot',
    fill: 'bg-pill-teal-dot',
    glyph: 'text-pill-teal-dot',
    tick: 'stroke-pill-teal-bg',
    diamond: 'fill-pill-teal-bg stroke-pill-teal-dot',
  },
  pink: {
    tint: 'bg-pill-pink-bg text-pill-pink-ink',
    edge: 'border-pill-pink-dot',
    fill: 'bg-pill-pink-dot',
    glyph: 'text-pill-pink-dot',
    tick: 'stroke-pill-pink-bg',
    diamond: 'fill-pill-pink-bg stroke-pill-pink-dot',
  },
};
