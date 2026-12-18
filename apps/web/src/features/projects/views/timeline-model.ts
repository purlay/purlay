/**
 * The Timeline's arithmetic (design 2026-12-12 `timeline-calendar-v1`, D-397, D-398), pure: no React, no clock, no page. Days
 * are workspace days (`YYYY-MM-DD`, D-375) counted as whole days from 1970-01-01, so a position on the grid is a product and a
 * day's weekday is a remainder. Today is the screen's (`ProjectWork.today`), never the browser's.
 *
 * - **What an item is drawn as**: both days, a bar over them; a due day and an estimate, a bar whose start is assumed — the
 *   estimate in working days (`WORKDAY_MINUTES` each) back from the due day; a due day alone, a milestone; a start alone, an
 *   open bar of three days whose end is not known; neither, nothing on the grid and a line in the No dates tray.
 * - **Weekends** are Saturday and Sunday until the workspace has holidays and a working week of its own (D-397); the week the
 *   scale counts starts as the language says.
 * - **The zoom** is a width of a day in px, between `PER_DAY_MIN` and `PER_DAY_MAX`: four presets, and anything between them
 *   from Ctrl + wheel or a pinch. The scale's tiers follow the width, not the preset.
 */
import { WORKDAY_MINUTES, type ItemTree, type SnapshotItem } from '@purlay/types';

const DAY_MS = 86_400_000;
const SATURDAY = 6;
const SUNDAY = 0;
export const DAYS_IN_WEEK = 7;

/** A workspace day as a whole number of days from 1970-01-01. */
export const dayNumber = (day: string): number =>
  Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** The workspace day a number is. */
export const dayName = (number: number): string =>
  new Date(number * DAY_MS).toISOString().slice(0, 10);

/** The weekday, 0 for Sunday to 6 for Saturday, as `Date` counts them. */
export const weekdayOf = (number: number): number => new Date(number * DAY_MS).getUTCDay();

export const isWeekend = (number: number): boolean => {
  const weekday = weekdayOf(number);
  return weekday === SATURDAY || weekday === SUNDAY;
};

/** The day the language starts its week on, 0 for Sunday to 6 for Saturday (D-397); Monday where the browser cannot say. */
export const weekStartOf = (locale: string): number => {
  try {
    const known = new Intl.Locale(locale) as Intl.Locale & {
      readonly getWeekInfo?: () => { readonly firstDay: number };
      readonly weekInfo?: { readonly firstDay: number };
    };
    const firstDay = known.getWeekInfo?.().firstDay ?? known.weekInfo?.firstDay ?? 1;
    return firstDay % DAYS_IN_WEEK;
  } catch {
    return 1;
  }
};

/** The first day of the week `number` is in, for a week starting on `weekStart`. */
export const weekOf = (number: number, weekStart: number): number =>
  number - ((weekdayOf(number) - weekStart + DAYS_IN_WEEK) % DAYS_IN_WEEK);

/** What an item is drawn as on the grid, its first and last day included. */
type SpanKind = 'bar' | 'assumed' | 'milestone' | 'open';
export interface Span {
  readonly kind: SpanKind;
  readonly start: number;
  readonly end: number;
}

/** An item with a start and no due day is drawn this many days long, its end left open. */
const OPEN_SPAN_DAYS = 3;

/** An estimate in working days, part of a day a day (`WORKDAY_MINUTES` each); none for no estimate or a zero one. */
export const estimateDays = (minutes: number | null): number | null =>
  minutes === null || minutes <= 0 ? null : Math.ceil(minutes / WORKDAY_MINUTES);

/** The day `count` working days end on `due`, counting `due` itself when it is one. */
const workingStart = (due: number, count: number): number => {
  let day = due;
  let counted = isWeekend(due) ? 0 : 1;
  while (counted < count) {
    day -= 1;
    if (!isWeekend(day)) counted += 1;
  }
  return day;
};

export const spanOf = (
  item: Pick<SnapshotItem, 'startsOn' | 'dueOn' | 'estimateMinutes'>,
): Span | null => {
  const { startsOn, dueOn, estimateMinutes } = item;
  if (startsOn !== null && dueOn !== null)
    return { kind: 'bar', start: dayNumber(startsOn), end: dayNumber(dueOn) };
  if (dueOn !== null) {
    const due = dayNumber(dueOn);
    const days = estimateDays(estimateMinutes);
    if (days === null) return { kind: 'milestone', start: due, end: due };
    return { kind: 'assumed', start: workingStart(due, days), end: due };
  }
  if (startsOn !== null) {
    const start = dayNumber(startsOn);
    return { kind: 'open', start, end: start + OPEN_SPAN_DAYS - 1 };
  }
  return null;
};

/** The days each item is drawn over, by its id: a container's are what it holds (`rollupsOf`), an item with no day has none. */
export const spansOf = (
  items: readonly SnapshotItem[],
  isContainer: (item: SnapshotItem) => boolean,
): ReadonlyMap<string, Span> => {
  const made = new Map<string, Span>();
  for (const item of items) {
    if (isContainer(item)) continue;
    const span = spanOf(item);
    if (span !== null) made.set(item.id, span);
  }
  return made;
};

/** Whole days an open item is past its due day; 0 when it is done, due today or later, or has no due day. */
export const daysLate = (item: Pick<SnapshotItem, 'state' | 'dueOn'>, today: number): number =>
  item.state === 'open' && item.dueOn !== null ? Math.max(0, today - dayNumber(item.dueOn)) : 0;

/** One line of the outline: an item, how deep it sits (0 at the top), whether it holds others and whether they are shown. */
export interface TimelineRow {
  readonly item: SnapshotItem;
  readonly depth: number;
  readonly parent: boolean;
  readonly open: boolean;
}

/** The outline's rows as the List draws its tree: each item, then its children while its branch is open. */
export const timelineRows = (
  tree: ItemTree,
  expanded: ReadonlySet<string>,
): readonly TimelineRow[] => {
  const rows: TimelineRow[] = [];
  const walk = (items: readonly SnapshotItem[], depth: number): void => {
    for (const each of items) {
      const children = tree.children.get(each.id);
      const parent = children !== undefined && children.length > 0;
      const open = parent && expanded.has(each.id);
      rows.push({ item: each, depth, parent, open });
      if (open) walk(children, depth + 1);
    }
  };
  walk(tree.roots, 0);
  return rows;
};

/** What a branch rolls up: the days everything under it spans, and how many of the items under it are done. */
export interface Rollup {
  readonly start: number | null;
  readonly end: number | null;
  readonly done: number;
  readonly total: number;
}

/** Every branch's rollup in one pass over the tree, children before their parent: a row reads its own, never walks. */
export const rollupsOf = (tree: ItemTree): ReadonlyMap<string, Rollup> => {
  const rollups = new Map<string, Rollup>();
  const visit = (id: string): Rollup | undefined => {
    const children = tree.children.get(id);
    if (children === undefined || children.length === 0) return undefined;
    let start: number | null = null;
    let end: number | null = null;
    let done = 0;
    let total = 0;
    for (const child of children) {
      total += 1;
      if (child.state === 'done') done += 1;
      const own = spanOf(child);
      const below = visit(child.id);
      for (const span of [own, below]) {
        if (span?.start == null || span.end === null) continue;
        start = start === null ? span.start : Math.min(start, span.start);
        end = end === null ? span.end : Math.max(end, span.end);
      }
      if (below !== undefined) {
        done += below.done;
        total += below.total;
      }
    }
    const rollup = { start, end, done, total };
    rollups.set(id, rollup);
    return rollup;
  };
  for (const root of tree.roots) visit(root.id);
  return rollups;
};

/** The work with neither day, for the No dates tray: never a container, whose days are what it holds. */
export const undatedOf = (
  items: readonly SnapshotItem[],
  isContainer: (item: SnapshotItem) => boolean,
): readonly SnapshotItem[] =>
  items.filter((each) => each.startsOn === null && each.dueOn === null && !isContainer(each));

/** Days the grid shows before the first item and after the last, and around today with nothing dated. */
const LEAD_DAYS = 21;
const TRAIL_DAYS = 42;
const TODAY_BEFORE = 14;
const TODAY_AFTER = 30;
const EMPTY_BEFORE = 30;
const EMPTY_AFTER = 90;

/** The days the grid spans: every item with room around it, today always within, from a week's first day. */
export const rangeOf = (
  spans: readonly { readonly start: number; readonly end: number }[],
  today: number,
  weekStart: number,
): { readonly first: number; readonly last: number } => {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    low = Math.min(low, span.start);
    high = Math.max(high, span.end);
  }
  if (low === Number.POSITIVE_INFINITY) {
    low = today - EMPTY_BEFORE;
    high = today + EMPTY_AFTER;
  }
  low = Math.min(low, today - TODAY_BEFORE);
  high = Math.max(high, today + TODAY_AFTER);
  return { first: weekOf(low - LEAD_DAYS, weekStart), last: high + TRAIL_DAYS };
};

export type ZoomId = 'day' | 'week' | 'month' | 'quarter';
/** The presets, closest first: a day's width at each. */
export const ZOOMS: readonly { readonly id: ZoomId; readonly perDay: number }[] = [
  { id: 'day', perDay: 48 },
  { id: 'week', perDay: 16 },
  { id: 'month', perDay: 4 },
  { id: 'quarter', perDay: 2 },
];
export const PER_DAY_MIN = 1.5;
export const PER_DAY_MAX = 72;

export const perDayOf = (zoom: ZoomId): number =>
  ZOOMS.find((each) => each.id === zoom)?.perDay ?? ZOOMS[1]?.perDay ?? PER_DAY_MIN;

/** The preset a width is closest to, on a log scale: what the zoom buttons show as chosen after a smooth zoom. */
export const nearestZoom = (perDay: number): ZoomId => {
  let best: ZoomId = 'week';
  let distance = Number.POSITIVE_INFINITY;
  for (const zoom of ZOOMS) {
    const apart = Math.abs(Math.log(perDay / zoom.perDay));
    if (apart < distance) {
      distance = apart;
      best = zoom.id;
    }
  }
  return best;
};

/** A day's width after a zoom by `factor`, held between the closest and the farthest. */
export const zoomBy = (perDay: number, factor: number): number =>
  Math.min(PER_DAY_MAX, Math.max(PER_DAY_MIN, perDay * factor));

/** Where the lane is scrolled to after the zoom, so the day under `anchor` (px into the lane's viewport) stays under it. */
export const anchoredScroll = ({
  scrollLeft,
  anchor,
  from,
  to,
}: {
  readonly scrollLeft: number;
  readonly anchor: number;
  readonly from: number;
  readonly to: number;
}): number => Math.max(0, ((scrollLeft + anchor) / from) * to - anchor);

export type Tier = 'day' | 'week' | 'month' | 'quarter';
const DAY_TIER_FROM = 28;
const WEEK_TIER_FROM = 9;
const MONTH_TIER_FROM = 3.5;

/** What the scale's lower line counts at a day's width: the tier changes where its labels stop fitting. */
export const tierOf = (perDay: number): Tier =>
  perDay >= DAY_TIER_FROM
    ? 'day'
    : perDay >= WEEK_TIER_FROM
      ? 'week'
      : perDay >= MONTH_TIER_FROM
        ? 'month'
        : 'quarter';

/** One label of the scale: the day it starts on and how many days it spans. */
export interface Tick {
  readonly day: number;
  readonly days: number;
}

const MONTHS_IN_QUARTER = 3;

const monthStart = (number: number): number => {
  const date = new Date(number * DAY_MS);
  return Math.round(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / DAY_MS);
};
const monthsLater = (start: number, months: number): number => {
  const date = new Date(start * DAY_MS);
  return Math.round(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1) / DAY_MS);
};
const yearStart = (number: number): number =>
  Math.round(Date.UTC(new Date(number * DAY_MS).getUTCFullYear(), 0, 1) / DAY_MS);
const quarterStart = (number: number): number => {
  const date = new Date(number * DAY_MS);
  const month = date.getUTCMonth() - (date.getUTCMonth() % MONTHS_IN_QUARTER);
  return Math.round(Date.UTC(date.getUTCFullYear(), month, 1) / DAY_MS);
};

/** Ticks from the one holding `from` to the one holding `to`, each from its start to the next's. */
const ticksBetween = (
  from: number,
  to: number,
  startOf: (number: number) => number,
  next: (start: number) => number,
): Tick[] => {
  const ticks: Tick[] = [];
  for (let start = startOf(from); start <= to;) {
    const after = next(start);
    ticks.push({ day: start, days: after - start });
    start = after;
  }
  return ticks;
};

/** The scale's two lines over the days `from` to `to`: months over days or weeks, years over months or quarters. */
export const scaleOf = (
  tier: Tier,
  from: number,
  to: number,
  weekStart: number,
): { readonly top: readonly Tick[]; readonly bottom: readonly Tick[] } => {
  const months = (): Tick[] => ticksBetween(from, to, monthStart, (start) => monthsLater(start, 1));
  const years = (): Tick[] =>
    ticksBetween(from, to, yearStart, (start) => monthsLater(start, MONTHS_IN_QUARTER * 4));
  switch (tier) {
    case 'day':
      return {
        top: months(),
        bottom: ticksBetween(
          from,
          to,
          (day) => day,
          (day) => day + 1,
        ),
      };
    case 'week':
      return {
        top: months(),
        bottom: ticksBetween(
          from,
          to,
          (day) => weekOf(day, weekStart),
          (day) => day + DAYS_IN_WEEK,
        ),
      };
    case 'month':
      return { top: years(), bottom: months() };
    case 'quarter':
      return {
        top: years(),
        bottom: ticksBetween(from, to, quarterStart, (start) =>
          monthsLater(start, MONTHS_IN_QUARTER),
        ),
      };
  }
};

/** The stretch of a line a label's words cover, in px. */
export interface Run {
  readonly from: number;
  readonly to: number;
}

/** Whether two labels' words, with `gap` px kept between them, would run into each other. */
export const labelsTouch = (a: Run, b: Run, gap: number): boolean =>
  a.from < b.to + gap && b.from < a.to + gap;

/** Each Saturday whose weekend touches the days `from` to `to`: the grid shades it and the Sunday after. */
export const weekendsIn = (from: number, to: number): readonly number[] => {
  const saturdays: number[] = [];
  let saturday = from - ((weekdayOf(from) - SATURDAY + DAYS_IN_WEEK) % DAYS_IN_WEEK);
  if (saturday + 1 < from) saturday += DAYS_IN_WEEK;
  for (; saturday <= to; saturday += DAYS_IN_WEEK) saturdays.push(saturday);
  return saturdays;
};
