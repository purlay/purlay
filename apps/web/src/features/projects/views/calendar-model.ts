/**
 * The Calendar's arithmetic (design 2026-12-12 `timeline-calendar-v1`, D-406), pure: no React, no clock, no page. Days are
 * workspace days counted as whole days from 1970-01-01 (`timeline-model.ts`), so a day's place in a week is a remainder.
 *
 * - **What an item is drawn as**: from its start to its due day when it has both and "Show spans" is on, else on its due day,
 *   else on its start. A container is never drawn; its days are what it holds.
 * - **A week's lanes**: each item that touches the week is cut to it (`continues` says it goes on past an edge), laid in the
 *   first lane free for all its days, what falls due in the week first so a long span never hides a due day. A month's week
 *   holds as many lanes as its height does, the last one kept for "+n more" on a day that has more than it can show.
 * - **A move** shifts both days by the same number of days, so an item keeps its length.
 */
import type { SnapshotItem } from '@purlay/types';
import { DAYS_IN_WEEK, dayName, dayNumber, weekOf, type Span } from './timeline-model';

/** A month is drawn as six weeks, so switching months never changes the grid's height. */
const MONTH_WEEKS = 6;
/** The agenda on a phone reaches this many days past the chosen one. */
const AGENDA_DAYS = 21;

export type CalendarMode = 'month' | 'week';

/** An item on the Calendar: the days it is drawn over, and how. */
export interface CalendarEntry {
  readonly item: SnapshotItem;
  readonly first: number;
  readonly last: number;
  /** Drawn from its start to its due day: both are known and spans are on. Else a due-only chip. */
  readonly ranged: boolean;
  /** What the item says of itself, for its card and its name. */
  readonly span: Span;
}

/** The days an item is drawn over; `null` for one with neither day. */
export const entryOf = (item: SnapshotItem, showSpans: boolean): CalendarEntry | null => {
  const { startsOn, dueOn } = item;
  if (startsOn !== null && dueOn !== null) {
    const start = dayNumber(startsOn);
    const due = dayNumber(dueOn);
    const span: Span = { kind: 'bar', start, end: due };
    return showSpans
      ? { item, first: start, last: due, ranged: true, span }
      : { item, first: due, last: due, ranged: false, span };
  }
  if (dueOn !== null) {
    const due = dayNumber(dueOn);
    return {
      item,
      first: due,
      last: due,
      ranged: false,
      span: { kind: 'milestone', start: due, end: due },
    };
  }
  if (startsOn !== null) {
    const start = dayNumber(startsOn);
    return {
      item,
      first: start,
      last: start,
      ranged: false,
      span: { kind: 'open', start, end: start },
    };
  }
  return null;
};

/** Every drawn item of the project, in the order given. */
export const entriesOf = (
  items: readonly SnapshotItem[],
  isContainer: (item: SnapshotItem) => boolean,
  showSpans: boolean,
): readonly CalendarEntry[] => {
  const made: CalendarEntry[] = [];
  for (const item of items) {
    if (isContainer(item)) continue;
    const entry = entryOf(item, showSpans);
    if (entry !== null) made.push(entry);
  }
  return made;
};

const asDate = (number: number): Date => new Date(number * 86_400_000);

/** The first day of the month `months` from the one holding `day` (0 for its own). */
export const monthStartOf = (day: number, months = 0): number => {
  const date = asDate(day);
  return Math.round(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1) / 86_400_000);
};

/** The month a day is in, as a number that orders: year × 12 + month. */
export const monthIndexOf = (day: number): number => {
  const date = asDate(day);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

/** The first day of each week the month holding `anchor` is drawn over: six, from the week its first day is in. */
export const monthWeeks = (anchor: number, weekStart: number): readonly number[] => {
  const first = weekOf(monthStartOf(anchor), weekStart);
  return Array.from({ length: MONTH_WEEKS }, (_, at) => first + at * DAYS_IN_WEEK);
};

/** One part of an item in one week: the columns it covers (0 at the week's first day), and what it goes on past. */
export interface Segment {
  readonly entry: CalendarEntry;
  readonly from: number;
  readonly to: number;
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
  /** The lane it is drawn in, from the top; unset for one that is not drawn (`hidden`). */
  readonly lane: number;
  /** Not drawn: the day's "+n more" counts it. */
  readonly hidden: boolean;
}

export interface WeekLayout {
  readonly segments: readonly Segment[];
  /** How many items touch each of the week's days. */
  readonly counts: readonly number[];
  /** How many of them each day's "+n more" says: those not drawn. */
  readonly more: readonly number[];
  /** The lanes in use, which is how tall the chips stand. */
  readonly lanes: number;
}

/** The entries by the week they touch, in one pass: a week's layout reads its own, never every item. */
export const bucketByWeek = (
  entries: readonly CalendarEntry[],
  weeks: readonly number[],
): readonly (readonly CalendarEntry[])[] => {
  const buckets: CalendarEntry[][] = weeks.map(() => []);
  const firstWeek = weeks[0];
  if (firstWeek === undefined) return buckets;
  for (const entry of entries) {
    const from = Math.max(0, Math.floor((entry.first - firstWeek) / DAYS_IN_WEEK));
    const to = Math.min(weeks.length - 1, Math.floor((entry.last - firstWeek) / DAYS_IN_WEEK));
    for (let at = from; at <= to; at += 1) buckets[at]?.push(entry);
  }
  return buckets;
};

/**
 * One week's chips in lanes. `maxLanes` is how many the week's height holds (the last kept for "+n more" where a day has more
 * than that), or `null` for as many as it takes (the week view).
 */
export const layoutWeek = (
  weekStart: number,
  entries: readonly CalendarEntry[],
  maxLanes: number | null,
): WeekLayout => {
  const counts = new Array<number>(DAYS_IN_WEEK).fill(0);
  const cut = entries.map((entry) => {
    const from = Math.max(entry.first, weekStart) - weekStart;
    const to = Math.min(entry.last, weekStart + DAYS_IN_WEEK - 1) - weekStart;
    for (let column = from; column <= to; column += 1) counts[column] = (counts[column] ?? 0) + 1;
    return {
      entry,
      from,
      to,
      continuesBefore: entry.first < weekStart,
      continuesAfter: entry.last > weekStart + DAYS_IN_WEEK - 1,
    };
  });
  // What ends in the week takes the first lanes; what goes on past it, the longer first. Ties by key, so a draw is stable.
  cut.sort(
    (a, b) =>
      Number(a.continuesAfter) - Number(b.continuesAfter) ||
      (a.continuesAfter
        ? a.from - b.from || b.entry.last - a.entry.last
        : a.to - b.to || a.from - b.from) ||
      a.entry.item.number - b.entry.item.number,
  );
  const taken: boolean[][] = [];
  const placed: Segment[] = cut.map((part) => {
    let lane = 0;
    const free = (at: number): boolean => {
      const row = taken[at];
      if (row === undefined) return true;
      for (let column = part.from; column <= part.to; column += 1)
        if (row[column] === true) return false;
      return true;
    };
    while ((maxLanes === null || lane < maxLanes) && !free(lane)) lane += 1;
    if (maxLanes !== null && lane >= maxLanes) return { ...part, lane: -1, hidden: true };
    const row = (taken[lane] ??= []);
    for (let column = part.from; column <= part.to; column += 1) row[column] = true;
    return { ...part, lane, hidden: false };
  });
  // A day with something not drawn gives its last lane to "+n more": what stood there over that day is not drawn either, which
  // can leave another day with something not drawn, so it is repeated until no chip stands over a "+n more".
  let segments = placed;
  if (maxLanes !== null) {
    for (let changed = true; changed;) {
      changed = false;
      const hiddenOn = new Array<number>(DAYS_IN_WEEK).fill(0);
      for (const part of segments)
        if (part.hidden)
          for (let column = part.from; column <= part.to; column += 1)
            hiddenOn[column] = (hiddenOn[column] ?? 0) + 1;
      segments = segments.map((part) => {
        if (part.hidden || part.lane !== maxLanes - 1) return part;
        for (let column = part.from; column <= part.to; column += 1) {
          if ((hiddenOn[column] ?? 0) === 0) continue;
          changed = true;
          return { ...part, lane: -1, hidden: true };
        }
        return part;
      });
    }
  }
  const shown = new Array<number>(DAYS_IN_WEEK).fill(0);
  let lanes = 0;
  for (const part of segments) {
    if (part.hidden) continue;
    lanes = Math.max(lanes, part.lane + 1);
    for (let column = part.from; column <= part.to; column += 1)
      shown[column] = (shown[column] ?? 0) + 1;
  }
  const more = counts.map((count, column) => count - (shown[column] ?? 0));
  return { segments, counts, more, lanes };
};

/** The entries that touch a day, what falls due that day first, then by key. */
export const entriesOn = (
  entries: readonly CalendarEntry[],
  day: number,
): readonly CalendarEntry[] =>
  entries
    .filter((entry) => entry.first <= day && entry.last >= day)
    .toSorted(
      (a, b) => Number(b.last === day) - Number(a.last === day) || a.item.number - b.item.number,
    );

/** A workspace day string `count` days on. */
const shiftedDay = (day: string, count: number): string => dayName(dayNumber(day) + count);

/** The days an item has after it moves `count` days: each it has is shifted, so its length is kept. */
export const movedDays = (
  item: Pick<SnapshotItem, 'startsOn' | 'dueOn'>,
  count: number,
): { readonly startsOn: string | null; readonly dueOn: string | null } => ({
  startsOn: item.startsOn === null ? null : shiftedDay(item.startsOn, count),
  dueOn: item.dueOn === null ? null : shiftedDay(item.dueOn, count),
});

/** Where a key moves the chosen day: a day or a week, the week's first or last day; `null` for a key that does not. */
export const dayAfterKey = (day: number, key: string, weekStart: number): number | null => {
  switch (key) {
    case 'ArrowLeft':
      return day - 1;
    case 'ArrowRight':
      return day + 1;
    case 'ArrowUp':
      return day - DAYS_IN_WEEK;
    case 'ArrowDown':
      return day + DAYS_IN_WEEK;
    case 'Home':
      return weekOf(day, weekStart);
    case 'End':
      return weekOf(day, weekStart) + DAYS_IN_WEEK - 1;
    default:
      return null;
  }
};

/** The days of the week starting on `first`, in order. */
export const daysOfWeek = (first: number): readonly number[] =>
  Array.from({ length: DAYS_IN_WEEK }, (_, at) => first + at);

/** A phone's agenda: each day from `from` with an item starting or falling due on it (the chosen day always), and those items. */
export interface AgendaDay {
  readonly day: number;
  readonly entries: readonly CalendarEntry[];
}

export const agendaOf = (entries: readonly CalendarEntry[], from: number): readonly AgendaDay[] => {
  const byDay = new Map<number, CalendarEntry[]>();
  const until = from + AGENDA_DAYS;
  for (const entry of entries) {
    for (const day of entry.first === entry.last ? [entry.last] : [entry.first, entry.last]) {
      if (day < from || day >= until) continue;
      const held = byDay.get(day);
      if (held === undefined) byDay.set(day, [entry]);
      else held.push(entry);
    }
  }
  const days: AgendaDay[] = [];
  for (let day = from; day < until; day += 1) {
    const held = byDay.get(day);
    if (held === undefined && day !== from) continue;
    days.push({
      day,
      entries: (held ?? []).toSorted(
        (a, b) => Number(b.last === day) - Number(a.last === day) || a.item.number - b.item.number,
      ),
    });
  }
  return days;
};
