/**
 * The headings held under a windowed list's head while the rows they head are scrolled under it (D-445): one element outside
 * the rows, out of the reading order, kept for the pointer; the real lines stay in their places for the keys and a screen
 * reader. With two levels (D-542) the second is held under the first, each pushed up and out by the next heading of its own or
 * of a level over it, as a list's section header is.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

/** One level of the headings held, the first over the next. */
interface StuckLevel {
  /** Its height in px: what it covers of the rows under the head, while it shows. */
  readonly height: number;
  /** The index of the line that heads the row at `index` at this level (itself for a heading), or none for a row none heads. */
  readonly headOf: (index: number) => number | null;
}

/** The headings a windowed list holds: swapped only when the line a level holds changes. */
export interface WindowedStuck {
  readonly levels: readonly StuckLevel[];
  /** Draws the held copy of the heading at `index`. */
  readonly render: (index: number) => React.ReactNode;
}

/** The rows as the window lays them out: how many, each one's top, and the row at a place among them. */
export interface StuckRows {
  readonly count: number;
  readonly topOf: (index: number) => number;
  readonly rowAt: (top: number) => number;
}

/** How tall every level held is together: the room a row brought into sight keeps clear. */
export const stuckHeightOf = (stuck: WindowedStuck | undefined): number =>
  stuck?.levels.reduce((height, level) => height + level.height, 0) ?? 0;

/**
 * The heading a level holds with its own top at `edge` among the rows, and by how much it is pushed up. The one that heads the
 * row just under where a held copy would end, once that heading has gone past the edge; a row there that another heading heads,
 * or none, pushes the copy up as it comes.
 */
const heldAt = (
  { height, headOf }: StuckLevel,
  { count, topOf, rowAt }: StuckRows,
  edge: number,
): { readonly heading: number | null; readonly push: number } => {
  if (count === 0) return { heading: null, push: 0 };
  const under = rowAt(edge + height - 1);
  const before = under === 0 ? null : headOf(under - 1);
  const pushed = under > 0 && topOf(under) > edge && headOf(under) !== before;
  const heading = pushed ? before : headOf(under);
  return {
    heading: heading !== null && topOf(heading) < edge ? heading : null,
    push: pushed ? topOf(under) - edge - height : 0,
  };
};

const HeldHeading = ({
  level,
  render,
  rows,
  below,
  hold,
}: {
  readonly level: StuckLevel;
  readonly render: WindowedStuck['render'];
  readonly rows: StuckRows;
  /** The height of the levels held over it. */
  readonly below: number;
  /** Set to what places it for a scroll of the rows. */
  readonly hold: (place: (top: number) => void) => void;
}): React.JSX.Element | null => {
  const [at, setAt] = useState<number | null>(null);
  // The copy's own box: moved up, without a render, as the next heading comes up under it.
  const copy = useRef<HTMLDivElement>(null);
  const drawn = useMemo(() => (at === null ? null : render(at)), [render, at]);
  // Where the rows were last scrolled to: other lines (a group folded, another grouping) may hold another heading there, and a
  // copy just drawn takes its place there too, so it is placed anew at every drawing.
  const last = useRef(0);
  useLayoutEffect(() => {
    const place = (top: number): void => {
      last.current = top;
      const { heading, push } = heldAt(level, rows, top + below);
      setAt(heading);
      if (copy.current !== null)
        copy.current.style.transform = push < 0 ? `translateY(${String(push)}px)` : '';
    };
    hold(place);
    place(last.current);
  });
  if (at === null) return null;
  return (
    // Clipped at the edge over it, so a copy pushed up goes under the head rather than over it. A clip, not a hidden
    // overflow: that would be a scroll box of its own, and the copy's sticky band would stick to it, not to the frame,
    // scrolling sideways with the rows (#1964).
    <div className="absolute inset-x-0 overflow-clip" style={{ top: below, height: level.height }}>
      <div ref={copy} className="h-full">
        {drawn}
      </div>
    </div>
  );
};

/**
 * The held headings, placed by `place` for a scroll of the rows: a binary search a level, and a render of a copy only when its
 * heading changes (D-369), never of the rows.
 */
export const HeldHeadings = ({
  stuck,
  rows,
  top,
  minWidth,
  place,
}: {
  readonly stuck: WindowedStuck;
  readonly rows: StuckRows;
  /** The head's height, which they are held under. */
  readonly top: number;
  readonly minWidth: number | undefined;
  readonly place: React.RefObject<(top: number) => void>;
}): React.JSX.Element => {
  const places = useRef<((top: number) => void)[]>([]);
  useLayoutEffect(() => {
    places.current.length = stuck.levels.length;
    place.current = (to): void => {
      for (const each of places.current) each(to);
    };
  });
  const wide = minWidth === undefined ? undefined : { minWidth };
  return (
    // No height of its own, so no row moves for it: its copies hang from it over the rows, under the head.
    <div
      aria-hidden="true"
      data-stuck-heading=""
      className="sticky z-sticky h-0"
      style={{ top, ...wide }}
    >
      {stuck.levels.map((level, at) => (
        <HeldHeading
          key={at}
          level={level}
          render={stuck.render}
          rows={rows}
          below={stuckHeightOf({ ...stuck, levels: stuck.levels.slice(0, at) })}
          hold={(held) => {
            places.current[at] = held;
          }}
        />
      ))}
    </div>
  );
};
