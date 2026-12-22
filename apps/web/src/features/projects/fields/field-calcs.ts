/**
 * What the List's bottom row says under each of the project's own fields (D-457, F8): the calculation the view keeps for it, over
 * the work the view shows — the items the filters and the search leave, folded or not, never a stage, as the row's other totals
 * (D-445). Pure, and counted on from the last count: a change of a few items weighs only those items again (#1966).
 *
 * - **A sum is exact.** A value holds at most four decimals, so it is summed in ten-thousandths as a `bigint`: a float summed on
 *   and taken off again drifts (0.1 + 0.2 − 0.1), and 5 000 values of up to 10^15 ten-thousandths pass 2^53.
 * - **The least and the greatest** are kept with how many items hold each value: a value taken off that was the least is looked
 *   for again only when no item holds it any more, among the values held (never among the items).
 * - **Empty is what the cell draws empty**: no value, or only options deleted since; a person who left the workspace is a value.
 */
import {
  calcFitsKind,
  defaultCalcOf,
  type FieldCalc,
  type ProjectDetail,
  type ProjectField,
  type SavedCalcs,
  type SnapshotFieldValue,
  type SnapshotItem,
} from '@purlay/types';
import { isWork } from '../project-work';
import { inKeyOrder } from '../views/calcs-address';
import { fieldColumnOf, optionsOf } from './field-text';
import { placeKey } from './field-values';

/** The calculations that say something. */
export type ShownCalc = Exclude<FieldCalc, 'none'>;

/** The calculation a field's column shows: the view's where it fits the field's kind, else the field's default. */
export const calcOf = (field: ProjectField, calcs: SavedCalcs | undefined): FieldCalc => {
  const kept = calcs?.[fieldColumnOf(field)];
  return kept !== undefined && calcFitsKind(field.kind, kept) ? kept : defaultCalcOf(field);
};

/**
 * The view's calculations with one field's set to `calc`: the field's entry left out where `calc` is its default, so a view keeps
 * only what differs from it; `undefined` where none is left.
 */
export const calcsWith = (
  calcs: SavedCalcs | undefined,
  field: ProjectField,
  calc: FieldCalc,
): SavedCalcs | undefined => {
  const key = fieldColumnOf(field);
  const rest = Object.entries(calcs ?? {}).filter(([held]) => held !== key);
  const next = calc === defaultCalcOf(field) ? rest : [...rest, [key, calc] as const];
  return next.length === 0 ? undefined : Object.fromEntries(inKeyOrder(next));
};

/** What a field's column says: the calculation and its number; `null` for an average, a least or a greatest of no value. */
export interface FieldSummary {
  readonly calc: ShownCalc;
  readonly value: number | null;
}
/** The columns' summaries by column key (`f:` and the field's id): a field whose calculation is none has none. */
export type FieldSummaries = ReadonlyMap<string, FieldSummary>;

/** A number's ten-thousandths: a value holds at most four decimals (`FIELD_NUMBER_DECIMALS_MAX`). */
const SCALE = 10_000;
const SCALE_BIG = 10_000n;

/** One field's running count: how many items hold a value, their sum, and, for a least or a greatest, how many hold each. */
interface Tally {
  readonly key: string;
  readonly field: ProjectField;
  readonly place: string;
  readonly calc: ShownCalc;
  filled: number;
  sum: bigint;
  readonly held: Map<number, number> | null;
  least: number | null;
  greatest: number | null;
}

/** The summaries with what they were counted from, so the next count can start from them. */
export interface CountedSummaries {
  readonly project: ProjectDetail;
  readonly fields: readonly ProjectField[];
  readonly calcs: SavedCalcs | undefined;
  readonly items: readonly SnapshotItem[];
  /** How many items are work: an empty count is the rest. */
  readonly work: number;
  /** Weighed on in place by the next count: only the last count is kept, so none reads them after. */
  readonly tallies: readonly Tally[];
  readonly summaries: FieldSummaries;
}

/** Whether a value is one the cell draws: a select's or a multi-select's options deleted since are none. */
const holds = (field: ProjectField, value: SnapshotFieldValue | undefined): boolean => {
  if (value === undefined) return false;
  if (field.kind === 'select' || field.kind === 'multi_select')
    return optionsOf(field, value).length > 0;
  if (field.kind === 'number') return typeof value === 'number';
  if (field.kind === 'checkbox') return value === true;
  return typeof value === 'string' && value !== '';
};

const tallyOf = (field: ProjectField, place: number, calc: ShownCalc): Tally => ({
  key: fieldColumnOf(field),
  field,
  place: placeKey(place),
  calc,
  filled: 0,
  sum: 0n,
  held: calc === 'min' || calc === 'max' ? new Map() : null,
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

/** Adds (`1`) or takes off (`-1`) one item's value of the field. */
const weigh = (tally: Tally, item: SnapshotItem, sign: 1 | -1): void => {
  const value = item.values?.[tally.place];
  if (!holds(tally.field, value)) return;
  tally.filled += sign;
  if (typeof value !== 'number' || tally.field.kind !== 'number') return;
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

const summaryOf = (tally: Tally, work: number): FieldSummary => {
  switch (tally.calc) {
    case 'sum':
      return { calc: 'sum', value: sumOf(tally.sum) };
    case 'average':
      return {
        calc: 'average',
        value: tally.filled === 0 ? null : sumOf(tally.sum) / tally.filled,
      };
    case 'min':
      return { calc: 'min', value: tally.least };
    case 'max':
      return { calc: 'max', value: tally.greatest };
    case 'filled':
      return { calc: 'filled', value: tally.filled };
    case 'empty':
      return { calc: 'empty', value: work - tally.filled };
  }
};

/** The fields whose calculation says something, each with its place in the snapshot's fields. */
const talliesOf = (fields: readonly ProjectField[], calcs: SavedCalcs | undefined): Tally[] =>
  fields.flatMap((field, place) => {
    const calc = calcOf(field, calcs);
    return calc === 'none' ? [] : [tallyOf(field, place, calc)];
  });

/** The same calculations of the same fields: what the last count can be counted on from. */
const sameCalcs = (a: readonly Tally[], b: readonly Tally[]): boolean => {
  const named = (tallies: readonly Tally[]): string =>
    tallies.map((tally) => `${tally.key}.${tally.calc}`).join(',');
  return named(a) === named(b);
};

/** The summaries made again, kept as they were where every one says the same: the row is not drawn again for nothing. */
const summariesOf = (
  tallies: readonly Tally[],
  work: number,
  was: FieldSummaries | null,
): FieldSummaries => {
  const next = new Map(tallies.map((tally) => [tally.key, summaryOf(tally, work)] as const));
  if (
    was !== null &&
    was.size === next.size &&
    [...next].every(([key, summary]) => {
      const before = was.get(key);
      return before?.calc === summary.calc && before.value === summary.value;
    })
  )
    return was;
  return next;
};

/**
 * The summaries after a change: from the last count where the project, its fields and the view's calculations are the same and
 * the items are the same ones in the same places, only the items that are new objects weighed again; else counted whole.
 */
export const fieldSummariesOf = (
  was: CountedSummaries | null,
  work: {
    readonly project: ProjectDetail;
    readonly fields: readonly ProjectField[];
    readonly items: readonly SnapshotItem[];
  },
  calcs: SavedCalcs | undefined,
): CountedSummaries => {
  const { project, fields, items } = work;
  if (
    was !== null &&
    was.items === items &&
    was.project === project &&
    was.fields === fields &&
    was.calcs === calcs
  )
    return was;
  const wanted = talliesOf(fields, calcs);
  const alike =
    was !== null &&
    was.project === project &&
    was.fields === fields &&
    was.items.length === items.length &&
    sameCalcs(was.tallies, wanted);
  if (!alike) return countedWhole(work, calcs, wanted, was?.summaries ?? null);
  let counted = was.work;
  for (let at = 0; at < items.length; at++) {
    const before = was.items[at];
    const now = items[at];
    if (before === now) continue;
    if (now === undefined || before?.id !== now.id)
      return countedWhole(work, calcs, wanted, was.summaries);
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
    fields,
    calcs,
    items,
    work: counted,
    tallies: was.tallies,
    summaries: summariesOf(was.tallies, counted, was.summaries),
  };
};

const countedWhole = (
  work: {
    readonly project: ProjectDetail;
    readonly fields: readonly ProjectField[];
    readonly items: readonly SnapshotItem[];
  },
  calcs: SavedCalcs | undefined,
  tallies: readonly Tally[],
  was: FieldSummaries | null,
): CountedSummaries => {
  let counted = 0;
  for (const item of work.items) {
    if (!isWork(work.project, item)) continue;
    counted += 1;
    for (const tally of tallies) weigh(tally, item, 1);
  }
  return {
    ...work,
    calcs,
    work: counted,
    tallies,
    summaries: summariesOf(tallies, counted, was),
  };
};
