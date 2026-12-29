/**
 * A list two people changed at once (#2483), saved whole or row by row: what the person did to it is laid on the list as it is
 * saved now. What they renamed, moved, added or removed is theirs; every other row is as it is saved, with a row somebody else
 * added meanwhile in it.
 */

/** How the rows of one kind of list are told apart and merged. */
export interface LaidRows<Row> {
  readonly keyOf: (row: Row) => string;
  /** The row as it is saved now, with only what the person changed of it. */
  readonly rowOf: (over: Row, mine: Row, now: Row) => Row;
  /** What stands for a row somebody else removed; `null` where it stays gone. */
  readonly removed: (over: Row, mine: Row) => Row | null;
}

/** `keys`, with each of `others` it has not put after the one it follows among them. */
const withPlaced = (keys: readonly string[], others: readonly string[]): readonly string[] => {
  const placed = [...keys];
  others.forEach((key, at) => {
    if (placed.includes(key)) return;
    const before = others[at - 1];
    placed.splice(before === undefined ? 0 : placed.indexOf(before) + 1, 0, key);
  });
  return placed;
};

/** `mine`, written over `over`, laid on what is saved `now`. */
export const laidList =
  <Row>({ keyOf, rowOf, removed }: LaidRows<Row>) =>
  (over: readonly Row[], mine: readonly Row[], now: readonly Row[]): readonly Row[] => {
    const byKey = (rows: readonly Row[]): ReadonlyMap<string, Row> =>
      new Map(rows.map((row) => [keyOf(row), row]));
    const inOrder = (rows: readonly Row[], among: ReadonlyMap<string, Row>): string =>
      rows
        .map(keyOf)
        .filter((key) => among.has(key))
        .join();
    const [was, theirs, saved] = [byKey(over), byKey(mine), byKey(now)];
    const moved = inOrder(over, theirs) !== inOrder(mine, was);
    const keys = moved
      ? withPlaced(mine.map(keyOf), now.map(keyOf))
      : withPlaced(now.map(keyOf), mine.map(keyOf));
    return keys.flatMap((key) => {
      const [before, wrote, is] = [was.get(key), theirs.get(key), saved.get(key)];
      if (wrote === undefined) return before === undefined && is !== undefined ? [is] : [];
      if (before === undefined) return [is ?? wrote];
      if (is !== undefined) return [rowOf(before, wrote, is)];
      const again = removed(before, wrote);
      return again === null ? [] : [again];
    });
  };
