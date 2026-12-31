/**
 * The arithmetic of the List's calculations (D-457 F8, D-542), for a built-in column and a project's field alike. Pure: one
 * pass over the items for however many columns, and counted on from the last count, so a change of a few items weighs only
 * those items again (#1966).
 *
 * - **An empty value is no zero** (`CalcReader` answers `undefined`): it is in no sum, average, least or greatest, and where
 *   no item holds a value those four say nothing.
 * - **A sum is exact.** A value holds at most four decimals, so it is summed in ten-thousandths as a `bigint`: a float summed
 *   on and taken off again drifts (0.1 + 0.2 − 0.1), and 5 000 values of up to 10^15 ten-thousandths pass 2^53.
 * - **The least and the greatest** are kept with how many items hold each value: a value taken off that was the least is
 *   looked for again only when no item holds it any more, among the values held (never among the items).
 */
import {
  COUNT_FIELD_CALCS,
  NUMBER_FIELD_CALCS,
  type FieldCalc,
  type ProjectDetail,
  type SnapshotItem,
} from '@purlay/types';
import { isWork } from '../project-work';

/** The calculations that say something. */
export type ShownCalc = Exclude<FieldCalc, 'none'>;

/** What an item holds in a column: its number, `true` for a value that is no number, `undefined` for none. */
export type CalcReader = (item: SnapshotItem) => number | true | undefined;

/** A column to count: its key, what to say of it, how to read an item, and what that reading was made from. */
export interface CountedColumn {
  readonly key: string;
  readonly counted: ShownCalc | null;
  readonly read: CalcReader;
  /** The same object while `read` reads the same: a column's count is counted on only then. */
  readonly from: unknown;
}

/** What a column says: the calculation and its number; `null` where no item holds a value to make it of. */
export interface CalcSummary {
  readonly calc: ShownCalc;
  readonly value: number | null;
}
export type CalcSummaries = ReadonlyMap<string, CalcSummary>;

/** A number's ten-thousandths: a value holds at most four decimals (`FIELD_NUMBER_DECIMALS_MAX`). */
const SCALE = 10_000;
const SCALE_BIG = 10_000n;

/** One column's running count: how many items hold a value, their sum, and, for a least or a greatest, how many hold each. */
interface Tally {
  readonly key: string;
  readonly calc: ShownCalc;
  readonly read: CalcReader;
  readonly from: unknown;
  filled: number;
  sum: bigint;
  readonly held: Map<number, number> | null;
  least: number | null;
  greatest: number | null;
}

const tallyOf = (
  { key, read, from }: Pick<CountedColumn, 'key' | 'read' | 'from'>,
  calc: ShownCalc,
  extremes: boolean = calc === 'min' || calc === 'max',
): Tally => ({
  key,
  calc,
  read,
  from,
  filled: 0,
  sum: 0n,
  held: extremes ? new Map() : null,
  least: null,
  greatest: null,
});

/** The least and the greatest of the values held, looked for again: only once the last item holding one of them is gone. */
const extremesAgain = (tally: Tally): void => {
  tally.least = null;
  tally.greatest = null;
  for (const value of tally.held?.keys() ?? []) {
    if (tally.least === null || value < tally.least) tally.least = value;
    if (tally.greatest === null || value > tally.greatest) tally.greatest = value;
  }
};

/** Adds (`1`) or takes off (`-1`) one item's value. */
const weigh = (tally: Tally, item: SnapshotItem, sign: 1 | -1): void => {
  const value = tally.read(item);
  if (value === undefined) return;
  tally.filled += sign;
  if (value === true) return;
  tally.sum += BigInt(sign) * BigInt(Math.round(value * SCALE));
  const held = tally.held;
  if (held === null) return;
  const count = (held.get(value) ?? 0) + sign;
  if (count > 0) {
    held.set(value, count);
    if (tally.least === null || value < tally.least) tally.least = value;
    if (tally.greatest === null || value > tally.greatest) tally.greatest = value;
    return;
  }
  held.delete(value);
  if (value === tally.least || value === tally.greatest) extremesAgain(tally);
};

/** A sum of ten-thousandths as a number: its whole part and its decimals apart, so a large sum keeps its decimals. */
const sumOf = (sum: bigint): number => Number(sum / SCALE_BIG) + Number(sum % SCALE_BIG) / SCALE;

/** One calculation's number from a count of `items` items. */
const numberOf = (tally: Tally, calc: ShownCalc, items: number): number | null => {
  switch (calc) {
    case 'sum':
      return tally.filled === 0 ? null : sumOf(tally.sum);
    case 'average':
      return tally.filled === 0 ? null : sumOf(tally.sum) / tally.filled;
    case 'min':
      return tally.least;
    case 'max':
      return tally.greatest;
    case 'filled':
      return tally.filled;
    case 'empty':
      return items - tally.filled;
  }
};

/** The columns that have something to say, each with a count of nothing yet. */
const talliesOf = (columns: readonly CountedColumn[]): Tally[] =>
  columns.flatMap((column) => (column.counted === null ? [] : [tallyOf(column, column.counted)]));

/** Every calculation of one column over the work given, in one pass: what its menu shows beside each choice. */
export const everyCalcOf = (
  read: CalcReader,
  items: readonly SnapshotItem[],
): ReadonlyMap<ShownCalc, number | null> => {
  const tally = tallyOf({ key: '', read, from: null }, 'filled', true);
  for (const item of items) weigh(tally, item, 1);
  return new Map(
    [...NUMBER_FIELD_CALCS, ...COUNT_FIELD_CALCS].map(
      (calc) => [calc, numberOf(tally, calc, items.length)] as const,
    ),
  );
};

/** The columns' summaries over the work given, counted whole. */
export const summariesOfItems = (
  columns: readonly CountedColumn[],
  items: readonly SnapshotItem[],
): CalcSummaries => {
  const tallies = talliesOf(columns);
  for (const item of items) for (const tally of tallies) weigh(tally, item, 1);
  return new Map(
    tallies.map((tally) => [
      tally.key,
      { calc: tally.calc, value: numberOf(tally, tally.calc, items.length) },
    ]),
  );
};

/** The summaries with what they were counted from, so the next count can start from them. */
export interface CountedSummaries {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  /** How many items are work: an empty count is the rest. */
  readonly work: number;
  /** Weighed on in place by the next count: only the last count is kept, so none reads them after. */
  readonly tallies: readonly Tally[];
  readonly summaries: CalcSummaries;
}

interface Counting {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
}

/** The same calculations read the same way: what the last count can be counted on from. */
const sameCalcs = (a: readonly Tally[], b: readonly Tally[]): boolean =>
  a.length === b.length &&
  a.every((tally, at) => {
    const other = b[at];
    return tally.key === other?.key && tally.calc === other.calc && tally.from === other.from;
  });

/** The summaries made again, kept as they were where every one says the same: the row is not drawn again for nothing. */
const summariesFrom = (
  tallies: readonly Tally[],
  work: number,
  was: CalcSummaries | null,
): CalcSummaries => {
  const next = new Map(
    tallies.map(
      (tally) =>
        [tally.key, { calc: tally.calc, value: numberOf(tally, tally.calc, work) }] as const,
    ),
  );
  if (
    was?.size === next.size &&
    [...next].every(([key, summary]) => {
      const before = was.get(key);
      return before?.calc === summary.calc && before.value === summary.value;
    })
  )
    return was;
  return next;
};

const countedWhole = (
  { project, items }: Counting,
  tallies: readonly Tally[],
  was: CalcSummaries | null,
): CountedSummaries => {
  let work = 0;
  for (const item of items) {
    if (!isWork(project, item)) continue;
    work += 1;
    for (const tally of tallies) weigh(tally, item, 1);
  }
  return { project, items, work, tallies, summaries: summariesFrom(tallies, work, was) };
};

/**
 * The summaries after a change: from the last count where the project and the columns' calculations are the same and the items
 * are the same ones in the same places, only the items that are new objects weighed again; else counted whole.
 */
export const countedOn = (
  was: CountedSummaries | null,
  work: Counting,
  columns: readonly CountedColumn[],
): CountedSummaries => {
  const { project, items } = work;
  const wanted = talliesOf(columns);
  const alike =
    was?.project === project && was.items.length === items.length && sameCalcs(was.tallies, wanted);
  if (!alike) return countedWhole(work, wanted, was?.summaries ?? null);
  if (was.items === items) return was;
  let counted = was.work;
  for (let at = 0; at < items.length; at++) {
    const before = was.items[at];
    const now = items[at];
    if (before === now) continue;
    if (now === undefined || before?.id !== now.id)
      return countedWhole(work, wanted, was.summaries);
    const workBefore = isWork(project, before);
    const workNow = isWork(project, now);
    counted += Number(workNow) - Number(workBefore);
    for (const tally of was.tallies) {
      if (workBefore) weigh(tally, before, -1);
      if (workNow) weigh(tally, now, 1);
    }
  }
  return {
    project,
    items,
    work: counted,
    tallies: was.tallies,
    summaries: summariesFrom(was.tallies, counted, was.summaries),
  };
};
