/**
 * Keeps the rows a person looks at where they are while lines come and go above them (`WindowedRows`): a hundred items refused
 * put a hundred lines under their rows, and the row in the middle of the screen is still the one that was there. A window's rows
 * are placed by arithmetic, so no browser's own scroll anchoring sees them move. Only lines that come and go by themselves are
 * made up for: a sort, a group folded or a row made moves the rows as the person asked.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';

/** Rows and where each starts, in px: `offsets[index]`, the total after the last. */
interface Placed<Row> {
  readonly rows: readonly Row[];
  readonly offsets: readonly number[];
}

interface RowKinds<Row> {
  readonly rowKey: (row: Row) => string;
  /** Whether a row is a line that comes and goes by itself under another. */
  readonly isAside: (row: Row) => boolean;
}

/** How tall the lines above a row are, and how many rows are not such lines; none where the row is not there. */
const above = <Row>(
  { rows, offsets }: Placed<Row>,
  key: string,
  { rowKey, isAside }: RowKinds<Row>,
): { readonly asides: number; readonly others: number } | null => {
  let asides = 0;
  let others = 0;
  for (const [index, row] of rows.entries()) {
    if (rowKey(row) === key) return { asides, others };
    if (isAside(row)) asides += (offsets[index + 1] ?? 0) - (offsets[index] ?? 0);
    else others += 1;
  }
  return null;
};

/** How far to scroll so the first row in sight at `top` stays where it is, with the lines above it others than they were. */
const asideShift = <Row>(
  was: Placed<Row>,
  now: Placed<Row>,
  top: number,
  kinds: RowKinds<Row>,
): number => {
  // At the very top nothing is above: what arrives there is to be seen.
  if (top <= 0) return 0;
  const first = was.rows.find(
    (row, index) => (was.offsets[index + 1] ?? 0) > top && !kinds.isAside(row),
  );
  if (first === undefined) return 0;
  const key = kinds.rowKey(first);
  const before = above(was, key, kinds);
  const after = above(now, key, kinds);
  if (before === null || before.others !== after?.others) return 0;
  return after.asides - before.asides;
};

/**
 * Scrolls by `asideShift` as the rows change, before the frame is drawn, and tells `moved` where the scroll is then. Gives back
 * what the window says each scroll with: read after the rows changed, the scroll may be cut short by rows that went.
 */
export const usePlaceKept = <Row>({
  viewport,
  rows,
  offsets,
  flowing,
  rowKey,
  isAside,
  moved,
}: {
  readonly viewport: React.RefObject<HTMLElement | null>;
  readonly rows: readonly Row[];
  /** None where every row is as tall as the next: no line comes and goes there. */
  readonly offsets: readonly number[] | null;
  /** The rows flow in the page, where the browser keeps their place itself. */
  readonly flowing: boolean;
  readonly rowKey: (row: Row) => string;
  readonly isAside: ((row: Row) => boolean) | undefined;
  readonly moved: (top: number) => void;
}): ((top: number) => void) => {
  const scrolledTo = useRef(0);
  const placed = useRef<Placed<Row> | null>(null);
  useLayoutEffect(() => {
    const was = placed.current;
    const now = flowing || offsets === null ? null : { rows, offsets };
    placed.current = now;
    const element = viewport.current;
    if (element === null || isAside === undefined || was === null || now === null) return;
    if (was.offsets === now.offsets) return;
    const shift = asideShift(was, now, scrolledTo.current, { rowKey, isAside });
    if (shift === 0) return;
    element.scrollTop = scrolledTo.current + shift;
    scrolledTo.current = element.scrollTop;
    moved(element.scrollTop);
  }, [viewport, rows, offsets, flowing, rowKey, isAside, moved]);
  return useCallback((top: number): void => {
    scrolledTo.current = top;
  }, []);
};
