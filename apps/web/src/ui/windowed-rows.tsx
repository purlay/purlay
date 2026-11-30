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
  const { start, end } = windowOf({ scrollTop, height, rowHeight, count, overscan: OVERSCAN });
  const drawn = Array.from({ length: end - start }, (_, offset) => start + offset);
  // The row with the tab stop stays in the page wherever the list is scrolled.
  if (count > 0 && (current < start || current >= end)) drawn.unshift(current);

  /** Scrolls `next` into sight, makes it the tab stop and focuses it once it is drawn. */
  const goTo = useCallback(
    (next: number): void => {
      const element = viewport.current;
      if (element === null) return;
      const top = next * rowHeight;
      const bottom = top + rowHeight;
      let scrolled = element.scrollTop;
      if (top < scrolled) scrolled = top;
      else if (bottom > scrolled + element.clientHeight) scrolled = bottom - element.clientHeight;
      element.scrollTop = scrolled;
      setScrollTop(scrolled);
      setActive(next);
      setToFocus(next);
    },
    [rowHeight],
  );

  useImperativeHandle(
    handle,
    (): WindowedRowsHandle => ({
      focusRow: (index): void => {
        if (index >= 0 && index < count) goTo(index);
      },
    }),
    [count, goTo],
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
        setScrollTop(event.currentTarget.scrollTop);
      }}
      className="relative h-full overflow-auto contain-strict"
    >
      <div className="relative" style={{ height: count * rowHeight }}>
        {drawn.map((index) => {
          const row = rows[index];
          if (row === undefined) return null;
          const attributes: RowAttributes = {
            'aria-rowindex': index + 1,
            tabIndex: index === current ? 0 : -1,
            className: 'absolute inset-x-0 top-0',
            style: { height: rowHeight, transform: `translateY(${String(index * rowHeight)}px)` },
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
