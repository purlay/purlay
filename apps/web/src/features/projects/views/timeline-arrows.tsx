/**
 * The Timeline's dependency arrows (design 2026-12-12 `timeline-calendar-v1`, D-403): one SVG layer under the rows, with only the
 * arrows that touch a row in the window, from the blocker's last day to the successor's first, elbows rounded, a head into the
 * successor. A conflict is red and dashed, the critical path 2px in ink, the arrows of the item under the pointer or the
 * keyboard in today's blue. An item of another project has no row here: its arrow is a short stub with a marker.
 *
 * Hidden from a screen reader: each bar's row says what blocks it, so the layer would only say it twice.
 */
import { lengthPx } from '@purlay/tokens';
import { memo } from 'react';
import { routeOf, type Dependency, type ItemLinks } from './timeline-links';
import type { Span, TimelineRow } from './timeline-model';

/** How far a stub of another project's arrow runs, the marker's size and how far an arrow stops short of a milestone's centre. */
const STUB = lengthPx['space-6'];
const MARKER = lengthPx['space-3'];
const DIAMOND = lengthPx['space-2'];

type Look = 'plain' | 'critical' | 'lit' | 'conflict';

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
  const top = start * rowHeight;
  const middle = (index: number): number => index * rowHeight - top + rowHeight / 2;
  const seen = new Set<string>();
  const lines: React.JSX.Element[] = [];
  const heads: React.JSX.Element[] = [];
  const marks: React.JSX.Element[] = [];
  for (let index = start; index < end; index += 1) {
    const id = rows[index]?.item.id;
    for (const dependency of (id === undefined ? undefined : links.get(id))?.dependencies ?? []) {
      if (seen.has(dependency.id)) continue;
      seen.add(dependency.id);
      const blockerAt = indexOf.get(dependency.blocker);
      const successorAt = indexOf.get(dependency.successor);
      const look = lookOf(dependency, critical, lit);
      let from: { x: number; y: number };
      let to: { x: number; y: number };
      if (dependency.elsewhere === 'blocker') {
        if (successorAt === undefined) continue;
        to = {
          x: enters(dependency.successorSpan, first, perDay),
          y: middle(successorAt),
        };
        from = { x: to.x - STUB, y: to.y };
        marks.push(
          <OtherProjectMark key={dependency.id} x={from.x - MARKER} y={from.y} look={look} />,
        );
      } else if (dependency.elsewhere === 'successor') {
        if (blockerAt === undefined) continue;
        from = {
          x: leaves(dependency.blockerSpan, first, perDay),
          y: middle(blockerAt),
        };
        to = { x: from.x + STUB, y: from.y };
        marks.push(<OtherProjectMark key={dependency.id} x={to.x + 2} y={to.y} look={look} />);
      } else {
        if (blockerAt === undefined || successorAt === undefined) continue;
        from = { x: leaves(dependency.blockerSpan, first, perDay), y: middle(blockerAt) };
        to = { x: enters(dependency.successorSpan, first, perDay), y: middle(successorAt) };
      }
      const route = routeOf(from, to, rowHeight);
      lines.push(
        <path key={dependency.id} d={route.line} data-dependency={look} className={LINE[look]} />,
      );
      heads.push(<path key={dependency.id} d={route.head} className={HEAD[look]} />);
    }
  }
  if (lines.length === 0) return null;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-timeline-arrows=""
      height={(end - start) * rowHeight}
      style={{ left: 'var(--timeline-outline)', top }}
      className="pointer-events-none absolute w-hair overflow-visible"
    >
      {lines}
      {heads}
      {marks}
    </svg>
  );
});
