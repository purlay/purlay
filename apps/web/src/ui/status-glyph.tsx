/**
 * A status's glyph (spec §1.5, design §6.26): how far along an item is, by shape, so colour is never the only cue. Drawn by
 * the Board, the List, the item panel and a reference chip in any text (D-391), which is why it is the core's and not the
 * projects module's: a message renders it without the module's chunk.
 */
import type { STATUS_GLYPHS } from '@purlay/types';
import { cn } from './cn';

export type StatusShape = (typeof STATUS_GLYPHS)[number];

const STATUS_SIZE = {
  xs: { box: 12, className: 'size-icon-sm' },
  sm: { box: 16, className: 'size-icon-compact' },
  md: { box: 16, className: 'size-icon-md' },
} as const;

/**
 * A status's glyph, at 12 or 16px (the design's 14 is the scale's 16, D-387 step 5): a dashed ring (to do), a ring half filled (in progress), three
 * quarters (in review), a filled disc with a check (done). The ring's radius leaves the 1.5 line inside the box.
 */
export const StatusGlyph = ({
  shape,
  size = 'xs',
  className,
  tick = 'stroke-table-surface',
}: {
  readonly shape: StatusShape;
  readonly size?: keyof typeof STATUS_SIZE;
  readonly className?: string;
  /** The check's stroke: the surface the glyph sits on, so the tick reads as cut out of the disc (a chip's own fill on a chip). */
  readonly tick?: string;
}): React.JSX.Element => {
  const { box: side, className: sized } = STATUS_SIZE[size];
  const c = side / 2;
  const r = c - 1.25;
  const inner = r - 1.75;
  const box = `0 0 ${String(side)} ${String(side)}`;
  const classes = cn('shrink-0', sized, className);
  if (shape === 'dashed') {
    return (
      <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke="currentColor"
          className="icon-stroke"
          strokeDasharray="2 1.6"
        />
      </svg>
    );
  }
  if (shape === 'check') {
    return (
      <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
        <circle cx={c} cy={c} r={r + 0.75} fill="currentColor" />
        <path
          d={`M${String(c - 2.4)} ${String(c)}l1.7 1.7 3.2-3.4`}
          fill="none"
          className={cn('icon-stroke', tick)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const wedge =
    shape === 'half'
      ? `M${String(c)} ${String(c - inner)}A${String(inner)} ${String(inner)} 0 0 1 ${String(c)} ${String(c + inner)}Z`
      : `M${String(c)} ${String(c - inner)}A${String(inner)} ${String(inner)} 0 1 1 ${String(c - inner)} ${String(c)}L${String(c)} ${String(c)}Z`;
  return (
    <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" className="icon-stroke" />
      <path d={wedge} fill="currentColor" />
    </svg>
  );
};
