/**
 * Keeps the rows a person looks at where they are while lines come and go above them (`WindowedRows`): a hundred items refused
 * put a hundred lines under their rows, and the row in the middle of the screen is still the one that was there. A window's rows
 * are placed by arithmetic, so no browser's own scroll anchoring sees them move. Only lines that come and go by themselves are
 * made up for: a sort, a group folded or a row made moves the rows as the person asked.
 *
 * A class, for the one thing no hook does: reading where the list stands as its rows are about to change (#2995). A scroll
 * kept from its events is a frame behind a hand, and one read after the change is already cut short by the rows that went.
 */
import { Component } from 'react';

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

interface PlaceKeptProps<Row> {
  readonly viewport: React.RefObject<HTMLElement | null>;
  readonly rows: readonly Row[];
  /** None where every row is as tall as the next: no line comes and goes there. */
  readonly offsets: readonly number[] | null;
  /** The rows flow in the page, where the browser keeps their place itself. */
  readonly flowing: boolean;
  readonly rowKey: (row: Row) => string;
  readonly isAside: ((row: Row) => boolean) | undefined;
  /** Told where the scroll is once it has been moved. */
  readonly moved: (top: number) => void;
}

const placedOf = <Row>({ rows, offsets, flowing }: PlaceKeptProps<Row>): Placed<Row> | null =>
  flowing || offsets === null ? null : { rows, offsets };

/** Draws nothing: scrolls by `asideShift` as the rows change, before the frame is drawn. */
export class PlaceKept<Row> extends Component<PlaceKeptProps<Row>> {
  /** Where the list stands, read before the new rows are in the page; nothing is read where no row moved. */
  override getSnapshotBeforeUpdate(was: PlaceKeptProps<Row>): number | null {
    const { viewport, offsets, isAside } = this.props;
    if (isAside === undefined || was.offsets === offsets) return null;
    return viewport.current?.scrollTop ?? null;
  }

  override componentDidUpdate(
    previous: PlaceKeptProps<Row>,
    _state: unknown,
    top: number | null,
  ): void {
    const { viewport, rowKey, isAside, moved } = this.props;
    const element = viewport.current;
    const was = placedOf(previous);
    const now = placedOf(this.props);
    if (top === null || element === null || isAside === undefined) return;
    if (was === null || now === null) return;
    const shift = asideShift(was, now, top, { rowKey, isAside });
    if (shift === 0) return;
    element.scrollTop = top + shift;
    moved(element.scrollTop);
  }

  override render(): null {
    return null;
  }
}
