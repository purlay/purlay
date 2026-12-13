/**
 * The Timeline's dependency arrows (design 2026-12-12 `timeline-calendar-v1`, D-403): one SVG layer under the rows, with only the
 * arrows that touch a row in the window, from the blocker's last day to the successor's first, elbows rounded, a head into the
 * successor. A conflict is red and dashed, the critical path 2px in ink, the arrows of the item under the pointer or the
 * keyboard in today's blue. An item of another project has no row here: its arrow is a short stub with a marker.
 *
 * Hidden from a screen reader: each bar's row says what blocks it, so the layer would only say it twice.
 */
import { lengthPx } from '@purlay/tokens';
import { memo, useMemo, useState } from 'react';
import { routeOf, type Dependency, type ItemLinks, type Point } from './timeline-links';
import type { Span, TimelineRow } from './timeline-model';

/** How far a stub of another project's arrow runs, the marker's size and how far an arrow stops short of a milestone's centre. */
const STUB = lengthPx['space-6'];
const MARKER = lengthPx['space-3'];
const DIAMOND = lengthPx['space-2'];

type Look = 'plain' | 'critical' | 'lit' | 'conflict';

/** The looks, the plain first: a conflict is drawn last, over the rest. */
const LOOKS: readonly Look[] = ['plain', 'critical', 'lit', 'conflict'];

const LINE: Readonly<Record<Look, string>> = {
  plain: 'fill-none stroke-timeline-arrow',
  critical: 'fill-none stroke-timeline-critical stroke-2',
  lit: 'fill-none stroke-timeline-today stroke-2',
  conflict: 'timeline-dashed fill-none stroke-timeline-conflict stroke-2',
};
const HEAD: Readonly<Record<Look, string>> = {
  plain: 'fill-timeline-arrow',
  critical: 'fill-timeline-critical',
  lit: 'fill-timeline-today',
  conflict: 'fill-timeline-conflict',
};
const MARK: Readonly<Record<Look, string>> = {
  plain: 'fill-none stroke-timeline-arrow',
  critical: 'fill-none stroke-timeline-critical',
  lit: 'fill-none stroke-timeline-today',
  conflict: 'fill-none stroke-timeline-conflict',
};

export interface ArrowsProps {
  /** The rows in the window: from `start` up to, not including, `end`. */
  readonly start: number;
  readonly end: number;
  readonly rowHeight: number;
  readonly perDay: number;
  /** The first day of the grid. */
  readonly first: number;
  /** An item's place in the rows. */
  readonly indexOf: ReadonlyMap<string, number>;
  readonly rows: readonly TimelineRow[];
  readonly links: ReadonlyMap<string, ItemLinks>;
  /** The items on the critical path, when it is shown. */
  readonly critical: ReadonlySet<string>;
  /** The item under the pointer or the keyboard, whose arrows are lit. */
  readonly lit: string | null;
}

/** Where an arrow leaves its blocker and where it enters its successor, in px from the lane's left. */
const leaves = (span: Span, first: number, perDay: number): number =>
  span.kind === 'milestone'
    ? (span.start - first + 0.5) * perDay + DIAMOND
    : (span.end + 1 - first) * perDay;
const enters = (span: Span, first: number, perDay: number): number =>
  span.kind === 'milestone'
    ? (span.start - first + 0.5) * perDay - DIAMOND
    : (span.start - first) * perDay;

const lookOf = (
  dependency: Dependency,
  critical: ReadonlySet<string>,
  lit: string | null,
): Look => {
  if (dependency.conflict) return 'conflict';
  if (lit !== null && (dependency.blocker === lit || dependency.successor === lit)) return 'lit';
  return critical.has(dependency.blocker) && critical.has(dependency.successor)
    ? 'critical'
    : 'plain';
};

/** A small box with an arrow leaving it: the item at that end is in another project. */
const OtherProjectMark = ({
  x,
  y,
  look,
}: {
  x: number;
  y: number;
  look: Look;
}): React.JSX.Element => (
  <path
    d="M7 2H3A1 1 0 0 0 2 3V9A1 1 0 0 0 3 10H9A1 1 0 0 0 10 9V7M8 2H10V4M10 2 6 6"
    transform={`translate(${String(x)} ${String(y - MARKER / 2)})`}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={MARK[look]}
  />
);

interface Drawn {
  readonly line: string;
  readonly head: string;
  readonly mark: React.JSX.Element | null;
}

/** An arrow's path, its head and, for another project's item, its marker; `null` where an end has no row to draw it from. */
const drawArrow = (
  dependency: Dependency,
  look: Look,
  blockerAt: number | undefined,
  successorAt: number | undefined,
  perDay: number,
  first: number,
  rowHeight: number,
): Drawn | null => {
  const middle = (index: number): number => index * rowHeight + rowHeight / 2;
  let from: Point;
  let to: Point;
  let mark: React.JSX.Element | null = null;
  if (dependency.elsewhere === 'blocker') {
    if (successorAt === undefined) return null;
    to = { x: enters(dependency.successorSpan, first, perDay), y: middle(successorAt) };
    from = { x: to.x - STUB, y: to.y };
    mark = <OtherProjectMark key={dependency.id} x={from.x - MARKER} y={from.y} look={look} />;
  } else if (dependency.elsewhere === 'successor') {
    if (blockerAt === undefined) return null;
    from = { x: leaves(dependency.blockerSpan, first, perDay), y: middle(blockerAt) };
    to = { x: from.x + STUB, y: from.y };
    mark = <OtherProjectMark key={dependency.id} x={to.x + 2} y={to.y} look={look} />;
  } else {
    if (blockerAt === undefined || successorAt === undefined) return null;
    from = { x: leaves(dependency.blockerSpan, first, perDay), y: middle(blockerAt) };
    to = { x: enters(dependency.successorSpan, first, perDay), y: middle(successorAt) };
  }
  return { ...routeOf(from, to, rowHeight), mark };
};

/**
 * Rows beyond the window that arrows are drawn for, and kept drawn until the window leaves them: a scroll that moves the window a
 * row at a time then changes nothing in the layer for many frames, and the page does not paint it again.
 */
const BAND_ROWS = 20;

export const TimelineArrows = memo(function TimelineArrows({
  start,
  end,
  rowHeight,
  perDay,
  first,
  indexOf,
  rows,
  links,
  critical,
  lit,
}: ArrowsProps): React.JSX.Element | null {
  const [band, setBand] = useState({ start, end });
  let held = band;
  if (start < band.start || end > band.end) {
    held = { start: Math.max(0, start - BAND_ROWS), end: end + BAND_ROWS };
    setBand(held);
  }
  // Every arrow of a look is one path, and every head of a look another: a layer of hundreds of elements costs the page more to
  // paint than the same strokes drawn as a few (measured, D-403).
  const layer = useMemo(() => {
    const seen = new Set<string>();
    const lines: Record<Look, string[]> = { plain: [], critical: [], lit: [], conflict: [] };
    const heads: Record<Look, string[]> = { plain: [], critical: [], lit: [], conflict: [] };
    const marks: React.JSX.Element[] = [];
    for (let index = held.start; index < held.end; index += 1) {
      const id = rows[index]?.item.id;
      for (const dependency of (id === undefined ? undefined : links.get(id))?.dependencies ?? []) {
        if (seen.has(dependency.id)) continue;
        seen.add(dependency.id);
        const look = lookOf(dependency, critical, lit);
        const drawn = drawArrow(
          dependency,
          look,
          indexOf.get(dependency.blocker),
          indexOf.get(dependency.successor),
          perDay,
          first,
          rowHeight,
        );
        if (drawn === null) continue;
        lines[look].push(drawn.line);
        heads[look].push(drawn.head);
        if (drawn.mark !== null) marks.push(drawn.mark);
      }
    }
    return { lines, heads, marks };
  }, [held.start, held.end, rows, links, critical, lit, indexOf, perDay, first, rowHeight]);
  const looks = LOOKS.filter((look) => layer.lines[look].length > 0);
  if (looks.length === 0) return null;
  // The layer has no size of its own: what it draws is outside its box (`overflow-visible`), placed from the top of the rows.
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-timeline-arrows=""
      style={{ left: 'var(--timeline-outline)' }}
      className="pointer-events-none absolute top-0 w-hair overflow-visible"
    >
      {looks.map((look) => (
        <g key={look}>
          <path
            d={layer.lines[look].join('')}
            data-dependency={look}
            data-arrows={layer.lines[look].length}
            className={LINE[look]}
          />
          <path d={layer.heads[look].join('')} className={HEAD[look]} />
        </g>
      ))}
      {layer.marks}
    </svg>
  );
});
