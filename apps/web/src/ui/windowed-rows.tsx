/**
 * A long list drawn in windows (D-366, design §6.25): of thousands of rows of one fixed height, only those in sight and a few
 * either side are in the page, each placed by `transform` in a spacer as tall as every row together, inside a viewport that
 * keeps its layout and paint to itself (`contain: strict`). A screen reader is told how many rows there are
 * (`aria-rowcount`) and where each drawn one is (`aria-rowindex`). One row holds the focus (a roving tab stop): the arrows,
 * Home, End and the page keys move it, the list scrolls to keep it in sight, and it stays mounted while the list is scrolled
 * away from it, so the focus is never lost to a row that left the page. A list shorter than `WINDOW_ALL_BELOW` is drawn whole.
 *
 * List, each Board column and My work draw their rows through it; the Timeline's days take the same `windowOf` on their
 * own axis when they are built.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/** Below this many rows every row is drawn: windowing a short list buys nothing and costs the browser's own find. */
export const WINDOW_ALL_BELOW = 200;
/** Rows drawn beyond each edge of the viewport, so a quick scroll finds them already there. */
const OVERSCAN = 5;

export interface WindowQuery {
  readonly scrollTop: number;
  readonly height: number;
  readonly rowHeight: number;
  readonly count: number;
  readonly overscan: number;
}

/** The rows to draw, `start` included and `end` not: those in sight and the overscan either side, or all of a short list. */
export const windowOf = ({
  scrollTop,
  height,
  rowHeight,
  count,
  overscan,
}: WindowQuery): {
  readonly start: number;
  readonly end: number;
} => {
  if (count < WINDOW_ALL_BELOW) return { start: 0, end: count };
  const first = Math.floor(scrollTop / rowHeight);
  const inSight = Math.ceil(height / rowHeight);
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, first + inSight + overscan),
  };
};

/** Each row's top in px, from their heights, and the total after the last: `offsets[count]` is the list's height. */
export const offsetsOf = (heights: readonly number[]): number[] => {
  const offsets = [0];
  let at = 0;
  for (const height of heights) {
    at += height;
    offsets.push(at);
  }
  return offsets;
};

/** Offsets with the rows they were laid out from, so the next rows can keep them. */
export interface Layout<Row> {
  readonly rows: readonly Row[];
  readonly offsets: readonly number[];
}

/**
 * The offsets after the rows changed (D-369): a List's status change gives a new rows array with one row a new object and
 * every height as it was, so with the same number of rows only the new objects are measured, and while each keeps its
 * height the last offsets are kept as they are; anything else is laid out whole.
 */
export const layoutOf = <Row,>(
  was: Layout<Row> | null,
  rows: readonly Row[],
  heightOf: (row: Row) => number,
): Layout<Row> => {
  if (was !== null && was.rows === rows) return was;
  if (was !== null && was.rows.length === rows.length) {
    let same = true;
    for (let at = 0; at < rows.length && same; at++) {
      const before = was.rows[at];
      const now = rows[at];
      if (before === now || before === undefined || now === undefined) continue;
      same = heightOf(before) === heightOf(now);
    }
    if (same) return { rows, offsets: was.offsets };
  }
  return { rows, offsets: offsetsOf(rows.map(heightOf)) };
};

/** The first row whose bottom is below `y`: a binary search over the offsets. */
const rowAt = (offsets: readonly number[], count: number, y: number): number => {
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((offsets[middle + 1] ?? 0) <= y) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low);
};

/** `windowOf` for rows of more than one height (a List's stage headings among its rows), by their offsets. */
export const windowOfOffsets = ({
  scrollTop,
  height,
  offsets,
  count,
  overscan,
}: {
  readonly scrollTop: number;
  readonly height: number;
  readonly offsets: readonly number[];
  readonly count: number;
  readonly overscan: number;
}): { readonly start: number; readonly end: number } => {
  if (count < WINDOW_ALL_BELOW) return { start: 0, end: count };
  const first = rowAt(offsets, count, scrollTop);
  const last = rowAt(offsets, count, scrollTop + height);
  return { start: Math.max(0, first - overscan), end: Math.min(count, last + 1 + overscan) };
};

/**
 * What a drawn row must carry: its place (a class the row joins to its own, and a style of its height and offset), its index
 * for a screen reader, its tab stop, and the handlers that track focus.
 */
interface RowAttributes {
  readonly 'aria-rowindex': number;
  readonly tabIndex: 0 | -1;
  readonly className: string;
  readonly style: React.CSSProperties;
  readonly ref: (element: HTMLElement | null) => void;
  readonly onFocus: () => void;
}

export interface WindowedRowsProps<Row> {
  /** The list's name for a screen reader. */
  readonly label: string;
  readonly rows: readonly Row[];
  /** Every row's height in px: one per use, so a row's place is arithmetic and nothing is measured. */
  readonly rowHeight: number;
  /**
   * A row whose height is not `rowHeight` (a List's stage heading): its own, still arithmetic, never measured. Without it every
   * row is `rowHeight` tall.
   */
  readonly heightOf?: (row: Row) => number;
  /**
   * A list short enough to be drawn whole (under `WINDOW_ALL_BELOW`) lays its rows out in the page's own flow, each as tall
   * as its words: a phone's List, whose titles wrap. A longer one is still windowed at its heights.
   */
  readonly flowWhenShort?: boolean;
  readonly rowKey: (row: Row) => string;
  /** Draws a row; it spreads the attributes on its outer element, which takes the row's own role. */
  readonly renderRow: (row: Row, attributes: RowAttributes, index: number) => React.ReactNode;
  /** The viewport's role: a grid of rows, or a tree grid for the List's tree. */
  readonly role?: 'grid' | 'treegrid';
  /**
   * A key the list does not take itself, from the row at `index`: the row to move the focus to (a tree's → and ←), or none.
   * Asked before the list's own keys, so a caller may also take one of those.
   */
  readonly moveFrom?: (key: string, index: number) => number | null;
  /** What the caller may ask of the list: focus a row, scrolling it into sight (focus coming back from a panel). */
  readonly handle?: React.Ref<WindowedRowsHandle>;
}

export interface WindowedRowsHandle {
  readonly focusRow: (index: number) => void;
  /** Scrolls a row into sight without moving the focus or the tab stop: a row made elsewhere, shown where it landed. */
  readonly showRow: (index: number) => void;
}

/** The row a key moves the focus to, or none for a key the list does not take. */
const nextIndex = (key: string, at: number, count: number, page: number): number | null => {
  switch (key) {
    case 'ArrowDown':
      return Math.min(count - 1, at + 1);
    case 'ArrowUp':
      return Math.max(0, at - 1);
    case 'PageDown':
      return Math.min(count - 1, at + page);
    case 'PageUp':
      return Math.max(0, at - page);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};

export const WindowedRows = <Row,>({
  label,
  rows,
  rowHeight,
  heightOf,
  flowWhenShort = false,
  rowKey,
  renderRow,
  role = 'grid',
  moveFrom,
  handle,
}: WindowedRowsProps<Row>): React.JSX.Element => {
  const viewport = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<number, HTMLElement>());
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  // A row the keys moved to, focused once it is drawn.
  const [toFocus, setToFocus] = useState<number | null>(null);

  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    setHeight(element.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setHeight(element.clientHeight);
      // The kept offset may trail the real one by less than a row (scrolls inside the window are not kept).
      setScrollTop(element.scrollTop);
    });
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    if (toFocus === null) return;
    elements.current.get(toFocus)?.focus({ preventScroll: true });
    setToFocus(null);
  }, [toFocus]);

  const count = rows.length;
  const current = Math.min(active, Math.max(0, count - 1));
  // Laid out again only where a row's height may have changed: a status change keeps every offset (D-369).
  const laidOut = useRef<{
    readonly heightOf: (row: Row) => number;
    readonly layout: Layout<Row>;
  } | null>(null);
  const offsets = useMemo(() => {
    if (heightOf === undefined) return null;
    const was = laidOut.current?.heightOf === heightOf ? laidOut.current.layout : null;
    const layout = layoutOf(was, rows, heightOf);
    laidOut.current = { heightOf, layout };
    return layout.offsets;
  }, [rows, heightOf]);
  const topOf = useCallback(
    (index: number): number => (offsets === null ? index * rowHeight : (offsets[index] ?? 0)),
    [offsets, rowHeight],
  );
  const heightAt = useCallback((index: number): number => topOf(index + 1) - topOf(index), [topOf]);
  const flowing = flowWhenShort && count < WINDOW_ALL_BELOW;
  const windowAt = (top: number): { readonly start: number; readonly end: number } =>
    offsets === null
      ? windowOf({ scrollTop: top, height, rowHeight, count, overscan: OVERSCAN })
      : windowOfOffsets({ scrollTop: top, height, offsets, count, overscan: OVERSCAN });
  const { start, end } = windowAt(scrollTop);
  const drawn = Array.from({ length: end - start }, (_, offset) => start + offset);
  // The row with the tab stop stays in the page wherever the list is scrolled.
  if (count > 0 && (current < start || current >= end)) drawn.unshift(current);

  /** Scrolls `next` into sight, the least that shows it whole. */
  const show = useCallback(
    (next: number): void => {
      const element = viewport.current;
      if (element === null) return;
      const drawnRow = flowing ? elements.current.get(next) : undefined;
      const top = drawnRow === undefined ? topOf(next) : drawnRow.offsetTop;
      const bottom = top + (drawnRow === undefined ? heightAt(next) : drawnRow.offsetHeight);
      let scrolled = element.scrollTop;
      if (top < scrolled) scrolled = top;
      else if (bottom > scrolled + element.clientHeight) scrolled = bottom - element.clientHeight;
      element.scrollTop = scrolled;
      setScrollTop(scrolled);
    },
    [topOf, heightAt, flowing],
  );
  /** Scrolls `next` into sight, makes it the tab stop and focuses it once it is drawn. */
  const goTo = useCallback(
    (next: number): void => {
      show(next);
      setActive(next);
      setToFocus(next);
    },
    [show],
  );

  useImperativeHandle(
    handle,
    (): WindowedRowsHandle => ({
      focusRow: (index): void => {
        if (index >= 0 && index < count) goTo(index);
      },
      showRow: (index): void => {
        if (index < 0 || index >= count) return;
        show(index);
        // Flowing in the page (a short list on a phone), the page is what scrolls; the focus moves its own way there.
        const drawnRow = flowing ? elements.current.get(index) : undefined;
        if (typeof drawnRow?.scrollIntoView === 'function')
          drawnRow.scrollIntoView({ block: 'nearest' });
      },
    }),
    [count, goTo, show, flowing],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>): void => {
      const element = viewport.current;
      if (element === null || count === 0) return;
      // A key from inside a row's own control (a menu button, a field) is the control's.
      if (
        !(event.target instanceof HTMLElement) ||
        event.target.getAttribute('aria-rowindex') === null
      )
        return;
      // A key held with a modifier is the screen's (Alt+↑ moves a row among its siblings), never a step of the focus.
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const page = Math.max(1, Math.floor(element.clientHeight / rowHeight));
      const next = moveFrom?.(event.key, current) ?? nextIndex(event.key, current, count, page);
      if (next === null || next < 0 || next >= count) return;
      event.preventDefault();
      goTo(next);
    },
    [count, current, rowHeight, moveFrom, goTo],
  );

  return (
    <div
      ref={viewport}
      role={role}
      aria-label={label}
      aria-rowcount={count}
      onKeyDown={onKeyDown}
      onScroll={(event) => {
        // Drawn again only when the scroll changes which rows are in the window: most scroll events of a fling stay
        // inside it, and drawing the window's rows on each of them was the List's whole cost of scrolling.
        const top = event.currentTarget.scrollTop;
        const next = windowAt(top);
        if (next.start !== start || next.end !== end) setScrollTop(top);
      }}
      className="relative h-full overflow-auto contain-strict"
    >
      <div
        className="relative"
        // A row can tell it is windowed, at a fixed height, from flowing at the height of its words.
        data-windowed={flowing ? undefined : ''}
        style={flowing ? {} : { height: topOf(count) }}
      >
        {drawn.map((index) => {
          const row = rows[index];
          if (row === undefined) return null;
          const attributes: RowAttributes = {
            'aria-rowindex': index + 1,
            tabIndex: index === current ? 0 : -1,
            className: flowing ? 'relative' : 'absolute inset-x-0 top-0',
            style: flowing
              ? {}
              : { height: heightAt(index), transform: `translateY(${String(topOf(index))}px)` },
            ref: (element) => {
              if (element === null) elements.current.delete(index);
              else elements.current.set(index, element);
            },
            onFocus: () => {
              setActive(index);
            },
          };
          return <RowSlot key={rowKey(row)}>{renderRow(row, attributes, index)}</RowSlot>;
        })}
      </div>
    </div>
  );
};

/** A row's place in the list's reconciliation, keyed by the row and not by its index, so a focused row keeps its element. */
const RowSlot = ({ children }: { readonly children: React.ReactNode }): React.ReactNode => children;
