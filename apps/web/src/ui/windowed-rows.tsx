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
 *
 * The List also gives it a head (D-429): a row of column heads drawn inside the same scroller, sticky at its top, so it moves
 * sideways with the rows and is row 1 of the grid. The roving tab stop is shared between the heads and the rows: ↑ from the
 * first row enters the head, ← → Home End walk it, ↓ and Escape come back. A row the keys reach is kept 8 px clear of the head
 * and of any sticky foot (`insetBottom`), so the focus is never under them (WCAG 2.4.11).
 *
 * The List's cells take the focus too (D-446, the APG tree grid): a row that has cells (`cellsOf`) is entered by → where the
 * caller's own → does nothing, its cells walked by ← → Home End, ← on the first giving the focus back to the row, Escape too.
 * ↑ ↓ and the page keys keep the column, remembered across a line that has no such cell (a heading) and into the head and the
 * foot; Ctrl or ⌘ with Home or End, and ⌘↑ ⌘↓, go to the body's first or last row. The roving tab stop is then the cell's, so
 * Tab and Shift+Tab leave the grid and come back to it. A foot of totals takes the focus as the head does: ↓ from the last row,
 * its cells walked, ↑ or Escape back.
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
import { cn } from './cn';
import {
  CELL_ATTRIBUTE,
  cellColumnOf,
  cellStep,
  gridKeyOf,
  jumpOf,
  ownRowOf,
  rowStep,
} from './grid-focus';

/** Below this many rows every row is drawn: windowing a short list buys nothing and costs the browser's own find. */
export const WINDOW_ALL_BELOW = 200;
/** Rows drawn beyond each edge of the viewport, so a quick scroll finds them already there. */
const OVERSCAN = 5;
/** The room a focused row keeps from sticky chrome over the rows, so its ring shows whole beside it (UX §7, room for the ring). */
const RING_ROOM = 8;

/**
 * Focuses a drawn row: its cell of `column` where it has one, brought whole into sight sideways as a head is (one pinned at the
 * left edge is always in sight), else the row itself.
 */
const focusLine = (line: HTMLElement, column: string | null): void => {
  const cell =
    column === null ? null : line.querySelector<HTMLElement>(`[${CELL_ATTRIBUTE}="${column}"]`);
  if (cell === null) {
    line.focus({ preventScroll: true });
    return;
  }
  cell.focus({ preventScroll: true });
  if (getComputedStyle(cell).position !== 'sticky')
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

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
  /** Spread on the row: the focus on it, or on one of its cells, makes it the row with the tab stop. */
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
}

/** What a column head that takes the focus carries: its share of the roving tab stop. */
export interface HeadCellAttributes {
  readonly tabIndex: 0 | -1;
  readonly 'data-head-cell': string;
  readonly onFocus: () => void;
}

/** What a cell of the foot carries: its share of the roving tab stop, as a head's. */
export interface FootCellAttributes {
  readonly tabIndex: 0 | -1;
  readonly 'data-foot-cell': string;
  readonly onFocus: () => void;
}

/** A row of totals drawn under the rows, inside the scroller, sticky at its foot: the grid's last row. */
interface WindowedFoot {
  /** Its height in px: what it covers of the rows at the foot. */
  readonly height: number;
  /** The columns whose cells take the focus, in the order the keys walk them. */
  readonly columns: readonly string[];
  /** The column ↓ from the last row lands on, where the focus was on no cell. */
  readonly landing: string;
  /**
   * Draws the row (`role="row"`), at `rowIndex`, the grid's last (`aria-rowindex`); each cell the keys reach spreads
   * `cell(column)`.
   */
  readonly render: (
    rowIndex: number,
    cell: (column: string) => FootCellAttributes,
  ) => React.ReactNode;
}

/**
 * A line held under the head while the rows it heads are scrolled under it (D-445): one element outside the rows, out of the
 * reading order, kept for the pointer. Swapped only when the line it holds changes; the real line stays in its place for the
 * keys and a screen reader.
 */
interface WindowedStuck {
  /** Its height in px: what it covers of the rows under the head, while it shows. */
  readonly height: number;
  /** The index of the line that heads the row at `index` (itself for a heading), or none for a row no line heads. */
  readonly headOf: (index: number) => number | null;
  /** Draws the held copy of the heading at `index`. */
  readonly render: (index: number) => React.ReactNode;
}

/** A head row drawn above the rows, inside the scroller. */
export interface WindowedHead {
  /** Its height in px, arithmetic like the rows': the rows start below it. */
  readonly height: number;
  /** The column ↑ from the first row lands on, until the focus has been on another head. */
  readonly landing: string;
  /**
   * The columns whose heads take the focus now. A head that held the tab stop and is gone (a column hidden, a narrower window, a
   * box no longer drawn) hands it back to the rows, so the grid is never left without one.
   */
  readonly columns: readonly string[];
  /**
   * Draws the head row (`role="row"`, `aria-rowindex={1}`). Each head the keys can reach spreads `cell(column)` on the element
   * that takes the focus — the head itself, or the one control it holds — in the order the keys walk them.
   */
  readonly render: (cell: (column: string) => HeadCellAttributes) => React.ReactNode;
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
  /**
   * The viewport is as tall as what it holds (its head, its rows, the room under them and its foot) and never taller, where
   * without it it fills its box: a box with less room shrinks it and the rows scroll (the List, My work). Its box must be a
   * flex column for it to shrink. Its height is set, so it keeps `contain: strict`: arithmetic where its rows are windowed, as
   * their places are, and measured where they flow at the height of their words.
   */
  readonly fit?: boolean;
  readonly rowKey: (row: Row) => string;
  /**
   * Draws a row; it spreads the attributes on its outer element, which takes the row's own role. `stopCell` is the column whose
   * cell holds the tab stop (`tabIndex` 0, the row's then -1), or none: only ever on one row.
   */
  readonly renderRow: (
    row: Row,
    attributes: RowAttributes,
    index: number,
    stopCell: string | null,
  ) => React.ReactNode;
  /**
   * The columns of a row whose cells take the focus (each marked `data-cell` with its column), in the order the keys walk
   * them; none for a row that has none (a heading, a phone's row). Without it no cell takes the focus.
   */
  readonly cellsOf?: (row: Row) => readonly string[] | null;
  /** The viewport's role: a grid of rows, or a tree grid for the List's tree. */
  readonly role?: 'grid' | 'treegrid';
  /**
   * A key the list does not take itself, from the row at `index`: the row to move the focus to (a tree's → and ←), or none.
   * Asked before the list's own keys, so a caller may also take one of those; asked only of a key on the row itself, never on
   * one of its cells, whose ← and → walk the cells.
   */
  readonly moveFrom?: (key: string, index: number) => number | null;
  /** What the caller may ask of the list: focus a row, scrolling it into sight (focus coming back from a panel). */
  readonly handle?: React.Ref<WindowedRowsHandle>;
  /** A head of column heads, sticky above the rows: row 1, the rows from 2. */
  readonly head?: WindowedHead;
  /** Sticky chrome over the rows' foot, in px (a bar over the list): a row the keys reach stays clear of it. */
  readonly insetBottom?: number;
  /** A row of totals under the rows, sticky at the foot: the grid's last row, kept clear of as the foot's chrome is. */
  readonly foot?: WindowedFoot | undefined;
  /** A heading held under the head while its rows scroll (the List's group heads). */
  readonly stuck?: WindowedStuck | undefined;
  /** How many columns the grid has (`aria-colcount`). */
  readonly colCount?: number | undefined;
  /**
   * How wide the head and the rows are at least, in px (the List's columns, D-433): wider than the list, they scroll sideways,
   * and the list says so (`data-scrolled-x`) once they have, for what stays pinned at its left edge to firm its edge, and while
   * any of them lies past its right edge (`data-more-x`), for a cue that there is more to see.
   */
  readonly minWidth?: number | undefined;
  /**
   * How wide what is pinned at the left edge is, in px (the box and Item, D-433): a cell the focus moves to is scrolled clear of
   * it, never left under it (WCAG 2.4.11).
   */
  readonly pinnedWidth?: number | undefined;
  /** Whether more than one row can be chosen (`aria-multiselectable`). */
  readonly multiselectable?: boolean | undefined;
}

export interface WindowedRowsHandle {
  readonly focusRow: (index: number) => void;
  /**
   * Focuses a row's cell of `column`, which takes the tab stop: where an editor in it closed by a key (D-448). A row without
   * that cell takes the focus itself.
   */
  readonly focusCell: (index: number, column: string) => void;
  /** Scrolls a row into sight without moving the focus or the tab stop: a row made elsewhere, shown where it landed. */
  readonly showRow: (index: number) => void;
}

export const WindowedRows = <Row,>({
  label,
  rows,
  rowHeight,
  heightOf,
  flowWhenShort = false,
  fit = false,
  rowKey,
  renderRow,
  cellsOf,
  role = 'grid',
  moveFrom,
  handle,
  head,
  insetBottom: insetBelow = 0,
  foot,
  stuck,
  colCount,
  minWidth,
  pinnedWidth,
  multiselectable,
}: WindowedRowsProps<Row>): React.JSX.Element => {
  const viewport = useRef<HTMLDivElement>(null);
  const headGroup = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<number, HTMLElement>());
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  // The row with the tab stop: its index, and its key, by which it is found again where the rows changed around it (a sort,
  // a row made above it); a row gone keeps the index, so the stop falls to the line now in its place (D-446).
  const [active, setActiveAt] = useState<{ readonly index: number; readonly key: string | null }>({
    index: 0,
    key: null,
  });
  // The head holding the tab stop while the focus is in the head (none while it is on a row), and the one ↑ lands on.
  const [heldStop, setHeadStop] = useState<string | null>(null);
  const [heldColumn, setHeadColumn] = useState<string | null>(null);
  // Only a head still drawn holds the stop, or is gone back to.
  const headStop = heldStop !== null && head?.columns.includes(heldStop) === true ? heldStop : null;
  const headColumn =
    heldColumn !== null && head?.columns.includes(heldColumn) === true ? heldColumn : null;
  // Gone once, it stays gone: drawn again, the column does not take the stop back from the row that has it.
  useEffect(() => {
    if (heldStop !== null && headStop === null) setHeadStop(null);
  }, [heldStop, headStop]);
  const footGroup = useRef<HTMLDivElement>(null);
  // The foot's cell holding the tab stop while the focus is in the foot, as the head's.
  const [heldFootStop, setFootStop] = useState<string | null>(null);
  const footStop =
    heldFootStop !== null && foot?.columns.includes(heldFootStop) === true ? heldFootStop : null;
  useEffect(() => {
    if (heldFootStop !== null && footStop === null) setFootStop(null);
  }, [heldFootStop, footStop]);
  // The column the keys walk the rows in (D-446): its cell takes the focus on a row that has one, and the column is kept
  // across a row that has none. None while the focus is on the rows themselves.
  const [cellColumn, setCellColumn] = useState<string | null>(null);
  // Between a pointer's press and its click: a focus then is the pointer's, and scrolling it would move what the click lands on.
  const pressing = useRef(false);
  // Whether rows run under the head, which then lifts with an edge.
  const [scrolled, setScrolled] = useState(false);
  // Whether the rows are scrolled sideways, and whether any of them lies past the right edge, for a list wider than itself.
  const [scrolledX, setScrolledX] = useState(false);
  const [moreX, setMoreX] = useState(false);
  /** Reads where the rows stand sideways: a scroll, a frame of another width or other columns may each change it. */
  // What was last read, so a scroll that changes neither asks no render: most of a fling's events change nothing (D-369).
  const readX = useRef({ scrolled: false, more: false });
  const measureX = useCallback(
    (element: HTMLElement): void => {
      if (minWidth === undefined) return;
      const scrolledNow = element.scrollLeft > 0;
      // A pixel's slack: a zoomed page rounds the widths, and the last pixel is no column out of sight.
      const moreNow = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      if (scrolledNow !== readX.current.scrolled) setScrolledX(scrolledNow);
      if (moreNow !== readX.current.more) setMoreX(moreNow);
      readX.current = { scrolled: scrolledNow, more: moreNow };
    },
    [minWidth],
  );
  const wide = minWidth === undefined ? undefined : { minWidth };
  const headHeight = head?.height ?? 0;
  const headRows = head === undefined ? 0 : 1;
  const footRows = foot === undefined ? 0 : 1;
  // What covers the rows' foot: the totals and what is over them.
  const insetBottom = insetBelow + (foot?.height ?? 0);
  // The heading held under the head, by its index, while its rows run under the head; none while the head shows its own.
  const [stuckAt, setStuckAt] = useState<number | null>(null);
  // The held copy's own box: moved up, without a render, as the next heading comes up under it.
  const stuckCopy = useRef<HTMLDivElement>(null);
  const renderStuck = stuck?.render;
  const heldCopy = useMemo(
    () => (stuckAt === null || renderStuck === undefined ? null : renderStuck(stuckAt)),
    [renderStuck, stuckAt],
  );
  // A row the keys moved to, focused once it is drawn. Each ask is its own object: asked again for the same row in the commit
  // that focused it (an editor ending once more as the focus leaves it), the ask outlives the clearing after the focus, and
  // a row's number alone would then stay asked, so the next ask for it would change nothing and focus nothing (#2018).
  const [toFocus, setToFocus] = useState<{ readonly index: number } | null>(null);
  // Whether a row was asked of a render not drawn yet: what this render holds is then not where the focus is going, so a
  // later ask in the same turn is asked of the render too, answered after it in its order.
  const asked = useRef(false);
  const focusOnceDrawn = useCallback((index: number): void => {
    asked.current = true;
    setToFocus({ index });
  }, []);

  // How tall a sideways scrollbar is (none where scrollbars overlay the content): a list that fits keeps room for it, so the
  // bar never takes the last row's place and makes the list scroll.
  const [barHeight, setBarHeight] = useState(0);

  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    const readBar = (): void => {
      setBarHeight(Math.max(0, element.offsetHeight - element.clientHeight));
    };
    setHeight(element.clientHeight);
    readBar();
    if (typeof ResizeObserver === 'undefined') return;
    // A scrollbar coming or going changes the content box, so it is read here too.
    const observer = new ResizeObserver(() => {
      setHeight(element.clientHeight);
      readBar();
      // The kept offset may trail the real one by less than a row (scrolls inside the window are not kept).
      setScrollTop(element.scrollTop);
      measureX(element);
    });
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [measureX]);

  // Other columns make the rows wider or narrower without the frame changing.
  useLayoutEffect(() => {
    if (viewport.current !== null) measureX(viewport.current);
  }, [minWidth, measureX]);

  useLayoutEffect(() => {
    if (toFocus === null) return;
    asked.current = false;
    // The column's cell where the row has one, else the row itself, the column kept for the next row that does.
    const line = elements.current.get(toFocus.index);
    if (line !== undefined) focusLine(line, cellColumn);
    setToFocus(null);
  }, [toFocus, cellColumn]);

  const count = rows.length;
  const current = useMemo(() => {
    const at = Math.min(active.index, Math.max(0, count - 1));
    const there = rows[at];
    // Still at its index, as after every step of the keys: no search.
    if (active.key === null || there === undefined || rowKey(there) === active.key) return at;
    const found = rows.findIndex((row) => rowKey(row) === active.key);
    return found === -1 ? at : found;
  }, [rows, active, count, rowKey]);
  const setActive = useCallback(
    (index: number): void => {
      const row = rows[index];
      const key = row === undefined ? null : rowKey(row);
      setActiveAt((was) => (was.index === index && was.key === key ? was : { index, key }));
    },
    [rows, rowKey],
  );
  const currentRow = rows[current];
  const currentCells = currentRow === undefined ? null : (cellsOf?.(currentRow) ?? null);
  // The cell holding the tab stop: the column's, on the row with the stop, while neither the head nor the foot holds it.
  const stopCell =
    cellColumn !== null &&
    headStop === null &&
    footStop === null &&
    currentCells?.includes(cellColumn) === true
      ? cellColumn
      : null;
  // A column gone from the rows that have cells (hidden, or the rows no longer drawn as columns) lets the column go: the
  // keys walk the rows again.
  const columnGone =
    cellColumn !== null && currentCells !== null && !currentCells.includes(cellColumn);
  useEffect(() => {
    if (columnGone) setCellColumn(null);
  }, [columnGone]);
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
  // Fitted, flowing rows are measured, whole pixels up: a fraction left over would scroll the list by a pixel.
  const rowsBox = useRef<HTMLDivElement>(null);
  const [flowedHeight, setFlowedHeight] = useState(0);
  const measureFlow = fit && flowing;
  useLayoutEffect(() => {
    const element = rowsBox.current;
    if (!measureFlow || element === null) return;
    const read = (): void => {
      setFlowedHeight(Math.ceil(element.getBoundingClientRect().height));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [measureFlow]);
  // The rows start below the head: the window is found from where the scroll is among them.
  const windowAt = (top: number): { readonly start: number; readonly end: number } => {
    const among = Math.max(0, top - headHeight);
    return offsets === null
      ? windowOf({ scrollTop: among, height, rowHeight, count, overscan: OVERSCAN })
      : windowOfOffsets({ scrollTop: among, height, offsets, count, overscan: OVERSCAN });
  };
  const { start, end } = windowAt(scrollTop);
  const drawn = Array.from({ length: end - start }, (_, offset) => start + offset);
  // The row with the tab stop stays in the page wherever the list is scrolled.
  if (count > 0 && (current < start || current >= end)) drawn.unshift(current);

  // What covers the rows at each edge, with the ring's room beside it: the head (and a heading held under it), the foot;
  // nothing at a bare edge. A held heading may show anywhere the rows are scrolled to, so its room is always kept.
  const coverTop = headHeight === 0 ? 0 : headHeight + (stuck?.height ?? 0) + RING_ROOM;
  const coverBottom = insetBottom === 0 ? 0 : insetBottom + RING_ROOM;
  // Fitted, the viewport is as tall as everything in it, a sideways scrollbar included; a box with less room shrinks it.
  const fittedHeight = fit
    ? headHeight + (flowing ? flowedHeight : topOf(count)) + insetBottom + barHeight
    : undefined;
  /** Scrolls `next` into sight, the least that shows it whole and clear of the head and the foot. */
  const show = useCallback(
    (next: number): void => {
      const element = viewport.current;
      if (element === null) return;
      const drawnRow = flowing ? elements.current.get(next) : undefined;
      const top = headHeight + (drawnRow === undefined ? topOf(next) : drawnRow.offsetTop);
      const bottom = top + (drawnRow === undefined ? heightAt(next) : drawnRow.offsetHeight);
      let to = element.scrollTop;
      if (top - coverTop < to) to = top - coverTop;
      else if (bottom + coverBottom > to + element.clientHeight)
        to = bottom + coverBottom - element.clientHeight;
      element.scrollTop = Math.max(0, to);
      setScrollTop(element.scrollTop);
    },
    [topOf, heightAt, flowing, headHeight, coverTop, coverBottom],
  );
  /**
   * Scrolls `next` into sight, makes it the tab stop and focuses it once it is drawn. The stop leaves the head or the foot now,
   * not when the row takes the focus: the walked cell is focusable only while it holds the stop (D-446).
   */
  const goTo = useCallback(
    (next: number, column: string | null = cellColumn): void => {
      show(next);
      // A row drawn that holds the stop already, in this column, with no other row asked: a cell's editor closing on it
      // (D-448). Nothing it draws changes, so it is focused now rather than asked of a render, and then of one more to clear
      // the ask: two renders of every drawn row in the frame of the save.
      const drawnThere = elements.current.get(next);
      const rowThere = rows[next];
      const holdsStop =
        rowThere !== undefined &&
        active.index === next &&
        active.key === rowKey(rowThere) &&
        heldStop === null &&
        heldFootStop === null &&
        cellColumn === column;
      if (drawnThere !== undefined && holdsStop && toFocus === null && !asked.current) {
        focusLine(drawnThere, column);
        return;
      }
      setActive(next);
      setHeadStop(null);
      setFootStop(null);
      focusOnceDrawn(next);
    },
    [
      show,
      setActive,
      focusOnceDrawn,
      rows,
      rowKey,
      active,
      heldStop,
      heldFootStop,
      cellColumn,
      toFocus,
    ],
  );

  useImperativeHandle(
    handle,
    (): WindowedRowsHandle => ({
      focusRow: (index): void => {
        if (index >= 0 && index < count) goTo(index);
      },
      focusCell: (index, column): void => {
        if (index < 0 || index >= count) return;
        setCellColumn(column);
        goTo(index, column);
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

  /** The cells of the head or the foot the keys can reach, in the order they walk them. */
  const edgeCells = (group: HTMLElement | null, marker: string): HTMLElement[] =>
    group === null ? [] : [...group.querySelectorAll<HTMLElement>(`[${marker}]`)];
  const headCells = (): HTMLElement[] => edgeCells(headGroup.current, 'data-head-cell');
  const footCells = (): HTMLElement[] => edgeCells(footGroup.current, 'data-foot-cell');

  /**
   * Focuses a head or a foot's cell and brings it whole into sight. Focus alone leaves a sticky head near the far edge mostly out
   * of view, so it is scrolled the least that shows it: sideways clear of the pinned columns (the scroller's left scroll
   * padding), at once, as a step of the keys never animates.
   */
  const focusEdge = (to: HTMLElement): void => {
    to.focus({ preventScroll: true });
    to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  /** The head's or the foot's cell of `wanted`'s column, else of `landing`'s, else its first. */
  const edgeCellOf = (
    cells: readonly HTMLElement[],
    marker: 'headCell' | 'footCell',
    wanted: readonly (string | null)[],
  ): HTMLElement | undefined => {
    for (const column of wanted) {
      const found = cells.find((each) => each.dataset[marker] === column);
      if (found !== undefined) return found;
    }
    return cells[0];
  };

  /**
   * A key on a head or on a foot's cell: the walk along it, and the way back to the rows — `toward` the rows (↓ from the head,
   * ↑ from the foot) to the row beside it, in this cell's column if the keys were walking a column, and Escape to the row itself.
   * A jump goes to the first or the last row as it does from a row. Nothing lies `away` from the rows, and a cell that is not a
   * control has no use for Space: neither scrolls the list.
   */
  const onEdgeKey = (
    event: React.KeyboardEvent<HTMLDivElement>,
    at: HTMLElement,
    cells: readonly HTMLElement[],
    column: string | null,
    edge: { readonly row: number; readonly toward: string; readonly away: string },
  ): void => {
    const jump = jumpOf(gridKeyOf(event));
    if (jump !== null || event.key === edge.toward || event.key === 'Escape') {
      if (count === 0 || (jump === null && (event.altKey || event.ctrlKey || event.metaKey)))
        return;
      event.preventDefault();
      setCellColumn(event.key === 'Escape' || cellColumn === null ? null : column);
      goTo(jump === 'first' ? 0 : jump === 'last' ? count - 1 : edge.row);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === edge.away || (event.key === ' ' && !(at instanceof HTMLButtonElement))) {
      event.preventDefault();
      return;
    }
    const next = cellStep(gridKeyOf(event), cells.indexOf(at), cells.length);
    if (next === null || next === 'row') return;
    const to = cells[next];
    if (to === undefined) return;
    event.preventDefault();
    focusEdge(to);
  };

  /**
   * A key on one of a row's cells: ← → Home End walk the row's cells, ← on the first and Escape give the focus back to the row.
   * Whether the key was taken; one not taken goes on as a key on the row (↑ ↓, the page keys, a jump).
   */
  const onCellKey = (event: React.KeyboardEvent<HTMLDivElement>, column: string): boolean => {
    const cells = currentCells ?? [];
    if (event.key === 'Escape') {
      // The row's own Escape (letting the chosen rows go) came first: a second one is this.
      if (event.defaultPrevented) return true;
      event.preventDefault();
      setCellColumn(null);
      focusOnceDrawn(current);
      return true;
    }
    const step = cellStep(gridKeyOf(event), cells.indexOf(column), cells.length, true);
    if (step === null) return false;
    event.preventDefault();
    setCellColumn(step === 'row' ? null : (cells[step] ?? null));
    focusOnceDrawn(current);
    return true;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const element = viewport.current;
    const target = event.target;
    if (element === null || !(target instanceof HTMLElement)) return;
    const onHead = target.closest<HTMLElement>('[data-head-cell]');
    if (onHead !== null && headGroup.current?.contains(onHead) === true) {
      onEdgeKey(event, onHead, headCells(), onHead.dataset['headCell'] ?? null, {
        row: 0,
        toward: 'ArrowDown',
        away: 'ArrowUp',
      });
      return;
    }
    const onFoot = target.closest<HTMLElement>('[data-foot-cell]');
    if (onFoot !== null && footGroup.current?.contains(onFoot) === true) {
      onEdgeKey(event, onFoot, footCells(), onFoot.dataset['footCell'] ?? null, {
        row: count - 1,
        toward: 'ArrowUp',
        away: 'ArrowDown',
      });
      return;
    }
    // Only a row and its cells are walked: a key from inside a row's own control (a menu button, a field) is the control's.
    const row = target.hasAttribute('aria-rowindex') ? target : ownRowOf(target);
    if (count === 0 || row?.getAttribute('aria-rowindex') == null) return;
    const column = cellColumnOf(target);
    if (column !== null && onCellKey(event, column)) return;
    // On a line that has no cell of the column, Escape lets the column go: the keys walk the rows again.
    if (column === null && cellColumn !== null && event.key === 'Escape') {
      if (event.defaultPrevented) return;
      event.preventDefault();
      setCellColumn(null);
      return;
    }
    const press = gridKeyOf(event);
    const jump = jumpOf(press);
    // A key held with a modifier is the screen's (Alt+↑ moves a row among its siblings), never a step of the focus: but a jump.
    if (jump === null && (press.alt || press.ctrl || press.meta)) return;
    // ↑ on the first row enters the head, in the column the keys walk, else at the one the focus last had there.
    if (jump === null && event.key === 'ArrowUp' && current === 0 && head !== undefined) {
      const to = edgeCellOf(headCells(), 'headCell', [cellColumn, headColumn, head.landing]);
      if (to === undefined) return;
      event.preventDefault();
      focusEdge(to);
      return;
    }
    // ↓ on the last row enters the foot, as ↑ on the first enters the head.
    if (jump === null && event.key === 'ArrowDown' && current === count - 1 && foot !== undefined) {
      const to = edgeCellOf(footCells(), 'footCell', [cellColumn, foot.landing]);
      if (to === undefined) return;
      event.preventDefault();
      focusEdge(to);
      return;
    }
    // A page is the rows that show between the head and the foot.
    const page = Math.max(
      1,
      Math.floor(
        (element.clientHeight - headHeight - (stuck?.height ?? 0) - insetBottom) / rowHeight,
      ),
    );
    const asked = column === null && jump === null ? moveFrom?.(event.key, current) : undefined;
    const next = asked ?? rowStep(press, current, count, page);
    // → on a row whose own → does nothing more (a leaf, an open branch) enters its first cell.
    const firstCell = currentCells?.[0];
    if (next === null && column === null && event.key === 'ArrowRight' && firstCell !== undefined) {
      event.preventDefault();
      setCellColumn(firstCell);
      focusOnceDrawn(current);
      return;
    }
    if (next === null || next < 0 || next >= count) return;
    event.preventDefault();
    goTo(next);
  };

  /**
   * The heading to hold under the head with the rows at `top`: the one heading the row just under where a held copy would
   * end, once that heading has gone under the head. The next heading coming up under the copy pushes it up and out, as a list's
   * section header does. A binary search, and a render only when the heading changes (D-369); the push is the copy's transform.
   */
  const holdHeading = (top: number): void => {
    if (stuck === undefined || count === 0) return;
    const probe =
      offsets === null
        ? Math.min(count - 1, Math.floor((top + stuck.height - 1) / rowHeight))
        : rowAt(offsets, count, top + stuck.height - 1);
    let heading = stuck.headOf(probe);
    let push = 0;
    if (heading === probe && probe > 0 && topOf(probe) > top) {
      push = topOf(probe) - top - stuck.height;
      heading = stuck.headOf(probe - 1);
    }
    const next = heading !== null && topOf(heading) < top ? heading : null;
    if (next !== stuckAt) setStuckAt(next);
    const copy = stuckCopy.current;
    if (copy !== null) copy.style.transform = push < 0 ? `translateY(${String(push)}px)` : '';
  };
  // Other lines (a group folded, another grouping) may hold another heading where the rows stand.
  useLayoutEffect(() => {
    const element = viewport.current;
    if (element !== null) holdHeading(element.scrollTop);
  });

  const cell = (column: string): HeadCellAttributes => ({
    tabIndex: headStop === column ? 0 : -1,
    'data-head-cell': column,
    onFocus: (): void => {
      setHeadStop(column);
      setHeadColumn(column);
      setFootStop(null);
    },
  });
  // The same function while the foot's stop stays, so the foot (memoised) is not drawn again for a step among the rows.
  const footCell = useCallback(
    (column: string): FootCellAttributes => ({
      tabIndex: footStop === column ? 0 : -1,
      'data-foot-cell': column,
      onFocus: (): void => {
        setFootStop(column);
        setHeadStop(null);
      },
    }),
    [footStop],
  );

  return (
    <div
      ref={viewport}
      role={role}
      aria-label={label}
      aria-rowcount={count + headRows + footRows}
      aria-colcount={colCount}
      aria-multiselectable={multiselectable}
      onKeyDown={onKeyDown}
      onPointerDownCapture={() => {
        pressing.current = true;
      }}
      onClickCapture={() => {
        pressing.current = false;
      }}
      onKeyDownCapture={() => {
        pressing.current = false;
      }}
      onBlur={(event) => {
        // A press that never clicked (a drag let go elsewhere) ends when the focus leaves the list.
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          pressing.current = false;
      }}
      onScroll={(event) => {
        // Drawn again only when the scroll changes which rows are in the window: most scroll events of a fling stay
        // inside it, and drawing the window's rows on each of them was the List's whole cost of scrolling.
        const top = event.currentTarget.scrollTop;
        const next = windowAt(top);
        if (next.start !== start || next.end !== end) setScrollTop(top);
        if (head !== undefined && top > 0 !== scrolled) setScrolled(top > 0);
        holdHeading(top);
        measureX(event.currentTarget);
      }}
      data-scrolled-x={scrolledX ? '' : undefined}
      data-more-x={moreX ? '' : undefined}
      // A property left undefined is not set.
      style={{ scrollPaddingLeft: pinnedWidth, height: fittedHeight }}
      className={cn('relative overflow-auto contain-strict', fit ? 'min-h-0' : 'h-full')}
    >
      {head === undefined ? null : (
        <div
          ref={headGroup}
          role="rowgroup"
          data-scrolled={scrolled ? '' : undefined}
          className="sticky top-0 z-sticky"
          style={{ height: headHeight, ...wide }}
        >
          {head.render(cell)}
        </div>
      )}
      {stuck === undefined ? null : (
        // No height of its own, so no row moves for it: its copy hangs from it over the rows, under the head.
        <div
          aria-hidden="true"
          data-stuck-heading=""
          className="sticky z-sticky h-0"
          style={{ top: headHeight, ...wide }}
        >
          {stuckAt === null ? null : (
            // Clipped at the head's foot, so a copy pushed up goes under the head rather than over it. A clip, not a hidden
            // overflow: that would be a scroll box of its own, and the copy's sticky band would stick to it, not to the frame,
            // scrolling sideways with the rows (#1964).
            <div
              className="absolute inset-x-0 top-0 overflow-clip"
              style={{ height: stuck.height }}
            >
              <div ref={stuckCopy} className="h-full">
                {heldCopy}
              </div>
            </div>
          )}
        </div>
      )}
      <div
        ref={rowsBox}
        role={head === undefined ? undefined : 'rowgroup'}
        // Fitted rows that flow keep what hangs past them (a phone's controls' wider press areas) from making the list scroll.
        className={cn('relative', measureFlow && 'overflow-y-clip')}
        // The rows' own box, between the head and the foot: where a drag measures its rows from.
        data-rows=""
        // A row can tell it is windowed, at a fixed height, from flowing at the height of its words.
        data-windowed={flowing ? undefined : ''}
        // Room after the last row as tall as what covers the rows' foot over the foot itself (the chosen rows' bar), so the
        // last rows scroll out from under it.
        style={
          flowing
            ? { marginBottom: insetBelow, ...wide }
            : { height: topOf(count), marginBottom: insetBelow, ...wide }
        }
      >
        {drawn.map((index) => {
          const row = rows[index];
          if (row === undefined) return null;
          const attributes: RowAttributes = {
            'aria-rowindex': index + 1 + headRows,
            tabIndex:
              index === current && headStop === null && footStop === null && stopCell === null
                ? 0
                : -1,
            className: flowing ? 'relative' : 'absolute inset-x-0 top-0',
            style: flowing
              ? {}
              : { height: heightAt(index), transform: `translateY(${String(topOf(index))}px)` },
            ref: (element) => {
              if (element === null) elements.current.delete(index);
              else elements.current.set(index, element);
            },
            onFocus: (event) => {
              setActive(index);
              setHeadStop(null);
              setFootStop(null);
              // A cell focused walks its column; the row pressed with the pointer walks the rows. A row the keys reached on
              // the way down a column (a heading) keeps the column for the next row that has its cell.
              const column = cellColumnOf(event.target);
              if (column !== null) setCellColumn(column);
              else if (event.target === event.currentTarget && pressing.current)
                setCellColumn(null);
              // Focused by Tab, the browser shows the row the least it can, which may leave it under the head. A press is
              // left where it is: scrolled now, the click that follows would land on another row.
              if (!pressing.current && (coverTop > 0 || coverBottom > 0)) show(index);
            },
          };
          return (
            <RowSlot key={rowKey(row)}>
              {renderRow(row, attributes, index, index === current ? stopCell : null)}
            </RowSlot>
          );
        })}
      </div>
      {foot === undefined ? null : (
        <div
          ref={footGroup}
          role="rowgroup"
          className="sticky bottom-0 z-sticky"
          style={{ height: foot.height, ...wide }}
        >
          {foot.render(count + headRows + 1, footCell)}
        </div>
      )}
    </div>
  );
};

/** A row's place in the list's reconciliation, keyed by the row and not by its index, so a focused row keeps its element. */
const RowSlot = ({ children }: { readonly children: React.ReactNode }): React.ReactNode => children;
