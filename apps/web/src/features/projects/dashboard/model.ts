/**
 * The dashboard's numbers (G0b, approved design v1.5), worked out from the two answers it reads: the overview's rows (health,
 * open and overdue work, done and total) and the dashboard's per-project counts. Pure: no clock, no words, so every number a
 * widget draws is tested here once, and the widgets can only agree with each other (spec v1.5 §1):
 *
 * - the ring's centre is the Active tile; the Overdue tile is the sum of the people rows;
 * - the burn-up's last point is the done work of the rows, its scope their total;
 * - this week's finished count is the burn-up's last week, and the status counts add up to the open work.
 *
 * A filter (lead, type, health) narrows the projects first; every widget then reads the same projects.
 */
import {
  AT_RISK_WINDOW_DAYS,
  addDays,
  mondayOf,
  type DashboardProject,
  type DashboardStage,
  type DashboardStatusKind,
  type OverviewRow,
  type ProjectDashboard,
} from '@purlay/types';
import { daysFrom, type DayOfInstant } from '../health-words';
import { leadKept } from '../overview-filter';

/** The health a filter narrows to: a health, or the projects with no work yet, as the table groups them. */
export type HealthFilter = 'late' | 'at_risk' | 'on_track' | 'empty' | 'done';

export interface DashboardFilters {
  readonly lead: string | null;
  readonly type: string | null;
  readonly health: HealthFilter | null;
}

export const TREND_WEEKS = [4, 8, 12] as const;
export type TrendWeeks = (typeof TREND_WEEKS)[number];
export const DUE_RANGES = [7, 14] as const;
export type DueRange = (typeof DUE_RANGES)[number];

/** A project with no work yet, as the table's own group says it: neither counted under On track nor filtered by it. */
const hasNoWork = (row: OverviewRow): boolean =>
  row.totalItems === 0 && row.health !== 'done' && row.reason === null;

/** The group a row is counted in: its health, or `empty` for no work yet. */
export const groupOf = (row: OverviewRow): HealthFilter => (hasNoWork(row) ? 'empty' : row.health);

/** One project as the dashboard reads it: its row and its counts. */
export interface DashRow {
  readonly row: OverviewRow;
  readonly counts: DashboardProject;
}

const EMPTY_COUNTS = (projectId: string): DashboardProject => ({
  projectId,
  templateName: null,
  templateId: null,
  finished: [],
  created: [],
  due: [],
  noDue: 0,
  status: { todo: 0, doing: 0, review: 0 },
  overdue: [],
  stages: [],
  next: null,
  lateForStage: { count: 0, first: null },
});

/** The rows joined to their counts, in the overview's order; a project the dashboard has not read yet counts nothing. */
export const joinRows = (
  rows: readonly OverviewRow[],
  dashboard: ProjectDashboard | undefined,
): readonly DashRow[] => {
  const counts = new Map(dashboard?.projects.map((project) => [project.projectId, project]));
  return rows.map((row) => ({
    row,
    counts: counts.get(row.projectId) ?? EMPTY_COUNTS(row.projectId),
  }));
};

/**
 * The Type filter's value of a project: its shipped template's key, so one template is one Type in either language, else the
 * name it kept; `null` with none.
 */
export const typeOf = (counts: DashboardProject): string | null =>
  counts.templateId ?? counts.templateName;

/** The projects the lead and type filters keep: what the KPI strip and the health widget count. */
export const scoped = (rows: readonly DashRow[], filters: DashboardFilters): readonly DashRow[] =>
  rows.filter(
    ({ row, counts }) =>
      leadKept(row, filters.lead) && (filters.type === null || typeOf(counts) === filters.type),
  );

/** And the health filter: what every other widget reads. */
/** Whether any filter is on: a sentence about "these filters" is only true then. */
export const isFiltered = (filters: DashboardFilters): boolean =>
  filters.health !== null || filters.lead !== null || filters.type !== null;

export const narrowed = (rows: readonly DashRow[], filters: DashboardFilters): readonly DashRow[] =>
  scoped(rows, filters).filter(
    ({ row }) => filters.health === null || groupOf(row) === filters.health,
  );

const sum = <T>(list: readonly T[], pick: (each: T) => number): number =>
  list.reduce((total, each) => total + pick(each), 0);

interface HealthCounts {
  readonly late: number;
  readonly at_risk: number;
  readonly on_track: number;
  readonly empty: number;
  readonly done: number;
}

const healthCounts = (rows: readonly DashRow[]): HealthCounts => {
  const counts = { late: 0, at_risk: 0, on_track: 0, empty: 0, done: 0 };
  for (const { row } of rows) counts[groupOf(row)] += 1;
  return counts;
};

/** The healths the ring draws: the active projects' groups, no work yet among them. */
const RING_HEALTHS = ['late', 'at_risk', 'on_track', 'empty'] as const;
export type RingHealth = (typeof RING_HEALTHS)[number];

export interface HealthRing {
  /** The ring's centre: the Active tile. */
  readonly active: number;
  /** Its parts, each a share of the active projects: they add up to the centre and to 100%. */
  readonly parts: readonly {
    readonly health: RingHealth;
    readonly count: number;
    readonly share: number;
    /** Its share as a whole percent: the parts' percents add up to 100 (largest remainder), or are all 0 with none active. */
    readonly percent: number;
  }[];
  /** Done projects, said beside the ring, never one of its parts. */
  readonly done: number;
}

/** The portfolio's health on one denominator, the active projects (G0b fix: "No work yet" was counted and never named). */
export const healthRing = (rows: readonly DashRow[]): HealthRing => {
  const counts = healthCounts(rows);
  const active = rows.length - counts.done;
  const percents = wholePercents(RING_HEALTHS.map((health) => counts[health]));
  return {
    active,
    parts: RING_HEALTHS.map((health, index) => ({
      health,
      count: counts[health],
      share: active === 0 ? 0 : counts[health] / active,
      percent: percents[index] ?? 0,
    })),
    done: counts.done,
  };
};

/**
 * Whole percents of a total that always add up to 100 (spec v1.6): each part's floor, then the points left over to the parts
 * with the largest remainders, first of equals first; never to a part that is zero.
 */
const wholePercents = (counts: readonly number[]): readonly number[] => {
  const total = counts.reduce((all, each) => all + each, 0);
  if (total === 0) return counts.map(() => 0);
  const raw = counts.map((count) => (count * 100) / total);
  const out = raw.map(Math.floor);
  let rest = 100 - out.reduce((all, each) => all + each, 0);
  const byRemainder = raw
    .map((value, index) => ({ index, remainder: value % 1 }))
    .toSorted((a, b) => b.remainder - a.remainder);
  for (const { index } of byRemainder) {
    if (rest === 0) break;
    if ((counts[index] ?? 0) === 0) continue;
    out[index] = (out[index] ?? 0) + 1;
    rest -= 1;
  }
  return out;
};

/** What Needs attention's number column says: always days (spec v1.6), and a zero is said as today. */
export interface AttentionFigure {
  readonly n: number;
  /** Days late (a stage or the project), days since the oldest overdue item, days left; `today` for a date due today. */
  readonly unit: 'late' | 'overdue' | 'left' | 'today';
}

export const attentionFigure = (row: OverviewRow, today: string): AttentionFigure | null => {
  if (row.health === 'late' && row.daysOver !== null && row.daysOver > 0)
    return { n: row.daysOver, unit: 'late' };
  const reason = row.reason;
  if (reason?.code === 'items_overdue') return { n: daysFrom(reason.date, today), unit: 'overdue' };
  if (reason?.code === 'stage_due_soon' || reason?.code === 'project_due_soon')
    return reason.days === 0 ? { n: 0, unit: 'today' } : { n: reason.days, unit: 'left' };
  if (row.daysOver !== null && row.daysOver < 0) return { n: -row.daysOver, unit: 'left' };
  return null;
};

/** The days the hero's "Due in the next 7 days" reads, today the first. */
export const DUE_WEEK_DAYS = 7;

/** One project's open tasks due from today through the `days` days that start with it. */
const dueCountWithin = (counts: DashboardProject, today: string, days: number): number => {
  const last = addDays(today, days - 1);
  return sum(
    counts.due.filter((each) => each.day >= today && each.day <= last),
    (each) => each.count,
  );
};

/** Open tasks due from today through the `days` days that start with it: the hero's "Due in the next 7 days". */
export const dueWithin = (rows: readonly DashRow[], today: string, days: number): number =>
  sum(rows, ({ counts }) => dueCountWithin(counts, today, days));

/**
 * The head's count (spec v1.6 "3 of 18 active projects, late only"): the projects the filters show, out of every active
 * project in the workspace. A health filter counts that health, Done among them.
 */
export const headCounts = (
  rows: readonly DashRow[],
  filters: DashboardFilters,
): { readonly shown: number; readonly all: number } => {
  const all = rows.filter(({ row }) => row.health !== 'done').length;
  const inScope = scoped(rows, filters);
  const shown =
    filters.health === null
      ? inScope.filter(({ row }) => row.health !== 'done').length
      : inScope.filter(({ row }) => groupOf(row) === filters.health).length;
  return { shown, all };
};

/** What a drill list lists: a kind and the one value it needs. */
export type Drill =
  | { readonly kind: 'overdue' }
  | { readonly kind: 'no_due' }
  | { readonly kind: 'person'; readonly person: string | null }
  | { readonly kind: 'status'; readonly status: DashboardStatusKind }
  | { readonly kind: 'due'; readonly due: string }
  /** The hero's "Finished, last 7 days": tasks finished from the viewer's day `since`. */
  | { readonly kind: 'finished'; readonly since: string }
  /** The hero's "Due in the next 7 days": open tasks due from `today` through the six days after it. */
  | { readonly kind: 'due7'; readonly today: string }
  /** The legend's "Done this month": the projects delivered and stages closed since the 1st, no task list. */
  | { readonly kind: 'month' };

/** How many of one project's tasks a drill lists, from the dashboard's own counts. */
const drillCountOf = (counts: DashboardProject, drill: Drill): number => {
  switch (drill.kind) {
    case 'overdue':
      return sum(counts.overdue, (each) => each.count);
    case 'person':
      return sum(
        counts.overdue.filter((each) => each.assigneeId === drill.person),
        (each) => each.count,
      );
    case 'no_due':
      return counts.noDue;
    case 'status':
      return counts.status[drill.status];
    case 'due':
      return sum(
        counts.due.filter((each) => each.day === drill.due),
        (each) => each.count,
      );
    case 'finished':
      return countFrom(counts.finished, drill.since);
    case 'due7':
      return dueCountWithin(counts, drill.today, DUE_WEEK_DAYS);
    case 'month':
      return 0;
  }
};

/**
 * A drill list's projects and how many of its tasks each holds, most first: from the dashboard's counts, so a chip is right
 * however few of a long list's pages have been read.
 */
export const drillByProject = (
  rows: readonly DashRow[],
  drill: Drill,
): readonly (readonly [projectId: string, count: number])[] =>
  rows
    .map(({ row, counts }) => [row.projectId, drillCountOf(counts, drill)] as const)
    .filter(([, count]) => count > 0)
    .toSorted((a, b) => b[1] - a[1]);

export interface Kpis {
  readonly active: number;
  readonly health: HealthCounts;
  /** Projects finished in the viewer's month, and the one finished last. */
  readonly doneThisMonth: number;
  readonly lastDone: { readonly name: string; readonly day: string } | null;
  readonly overdue: number;
}

/**
 * A project delivered, as the drill lists draw it (dashboard v1.7 §2): its name, the viewer's day it finished on, the due date it
 * was judged against and the days it finished after it (`null` on time or with no date), its tasks (`null` for an archived
 * project the overview no longer holds) and its lead.
 */
export interface Delivered {
  readonly projectId: string;
  readonly name: string;
  readonly day: string;
  readonly dueOn: string | null;
  readonly lateDays: number | null;
  readonly items: number | null;
  readonly leadId: string | null;
}

/** The days after its due date a project finished on `day`; `null` on time, early or with no due date. */
const lateBy = (dueOn: string | null, day: string): number | null => {
  if (dueOn === null) return null;
  const late = daysFrom(dueOn, day);
  return late > 0 ? late : null;
};

/**
 * The one rule of a delivered project, which "Done this month", "Finished, last 7 days", This week, the Finished list and every
 * export count by: it is done now, on the day of its newest finish. A project reopened since is not delivered, whenever it
 * finished.
 */
export const isDelivered = (
  row: OverviewRow,
): row is OverviewRow & { readonly finishedAt: string } =>
  row.health === 'done' && row.finishedAt !== null;

/**
 * The projects finished in the viewer's month, newest first: what the legend's "Done this month" counts and its list draws. Read
 * from the overview's rows, so a finish before the recorded week began is still in it.
 */
export const deliveredThisMonth = (
  rows: readonly DashRow[],
  today: string,
  dayOf: DayOfInstant,
): readonly Delivered[] => {
  const month = today.slice(0, 7);
  return rows
    .flatMap(({ row }): Delivered[] => {
      if (!isDelivered(row)) return [];
      const day = dayOf(row.finishedAt);
      if (day.slice(0, 7) !== month) return [];
      return [
        {
          projectId: row.projectId,
          name: row.name,
          day,
          dueOn: row.dueOn,
          lateDays: lateBy(row.dueOn, day),
          items: row.totalItems,
          leadId: row.leadId,
        },
      ];
    })
    .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
};

export const kpis = (rows: readonly DashRow[], today: string, dayOf: DayOfInstant): Kpis => {
  const health = healthCounts(rows);
  const finished = deliveredThisMonth(rows, today, dayOf);
  const last = finished[0];
  return {
    active: rows.length - health.done,
    health,
    doneThisMonth: finished.length,
    lastDone: last === undefined ? null : { name: last.name, day: last.day },
    overdue: sum(rows, ({ row }) => row.overdueItems),
  };
};

/** Tasks counted on days from `from` (inclusive) on. */
const countFrom = (days: readonly { day: string; count: number }[], from: string): number =>
  sum(
    days.filter((each) => each.day >= from),
    (each) => each.count,
  );

/** Tasks finished in the week reviewed: from the start of the viewer's day `since`, the first of the last seven. */
export const finishedSince = (rows: readonly DashRow[], since: string): number =>
  sum(rows, ({ counts }) => countFrom(counts.finished, since));

export interface BurnPoint {
  /** The day the point stands on: the start of that day, the last point now. */
  readonly day: string;
  readonly done: number;
  readonly scope: number;
  /** Finished between the point before and this one; `null` for the first. */
  readonly finished: number | null;
}

export interface BurnUp {
  readonly points: readonly BurnPoint[];
  /** Tasks a week: the median of the last six weeks, whatever the range drawn (spec v1.6). */
  readonly pace: number;
  /** The day the projection runs to: the end of the quarter, or of the next when this one ends within a week. */
  readonly horizon: string;
  /**
   * Done by the horizon at this pace, never past the scope; `null` when one of the four weeks holds most of what finished: a
   * burst (an import, a bulk close) is not a pace, and a projection from it could not be quoted.
   */
  readonly projected: number | null;
  /** The week that holds more than half of the six weeks' finished work, and its share; `null` when none does. */
  readonly burst: { readonly week: string; readonly share: number } | null;
}

/** The weeks the pace is the median of, fixed so the projection never moves with the range drawn. */
export const PACE_WEEKS = 6;
/** One week holding more than this share of the window's finished work makes the pace a burst. */
const BURST_SHARE = 0.5;

/** Tasks finished in each of the last six weeks, oldest first, with the day each starts: the last is the week reviewed. */
const paceWeeks = (
  rows: readonly DashRow[],
  today: string,
): readonly { readonly from: string; readonly count: number }[] =>
  Array.from({ length: PACE_WEEKS }, (_, index) => {
    const from = addDays(today, -7 * (PACE_WEEKS - index));
    // The last week runs to today's end, as the burn-up's last step does.
    const to = index === PACE_WEEKS - 1 ? addDays(today, 1) : addDays(from, 7);
    return {
      from,
      count: sum(rows, ({ counts }) =>
        sum(
          counts.finished.filter((each) => each.day >= from && each.day < to),
          (each) => each.count,
        ),
      ),
    };
  });

/** The middle of the counts: the mean of the two middle ones for an even number, rounded. */
const medianOf = (counts: readonly number[]): number => {
  const sorted = counts.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);
  return Math.round(value);
};

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'] as const;

/** The last day of `today`'s quarter, or of the next quarter when fewer than seven days are left. */
export const horizonOf = (today: string): string => {
  const year = Number(today.slice(0, 4));
  const candidates = [year, year + 1].flatMap((each) =>
    QUARTER_ENDS.map((end) => `${String(each)}-${end}`),
  );
  return candidates.find((day) => daysFrom(today, day) >= 7) ?? `${String(year + 1)}-12-31`;
};

/**
 * Done against scope, a point every week back from today for `weeks` weeks (spec v1.5 §3). A point at a past day is the work as it
 * stood at that day's start: done now less what was finished since, scope now less what was made since. Approximate: a deleted
 * task, or one moved between projects, leaves no trace in the dates.
 */
export const burnUp = (rows: readonly DashRow[], today: string, weeks: TrendWeeks): BurnUp => {
  const doneNow = sum(rows, ({ row }) => row.doneItems);
  const scopeNow = sum(rows, ({ row }) => row.totalItems);
  const days = Array.from({ length: weeks }, (_, index) =>
    addDays(today, -7 * (weeks - 1 - index)),
  );
  const stood = days.map((day, index) => {
    if (index === days.length - 1) return { day, done: doneNow, scope: scopeNow };
    const done = doneNow - sum(rows, ({ counts }) => countFrom(counts.finished, day));
    const scope = scopeNow - sum(rows, ({ counts }) => countFrom(counts.created, day));
    return { day, done: Math.max(0, done), scope: Math.max(0, scope, done) };
  });
  const points = stood.map((point, index): BurnPoint => ({
    ...point,
    finished: index === 0 ? null : point.done - (stood[index - 1]?.done ?? point.done),
  }));
  const weekly = paceWeeks(rows, today);
  const finished = sum(weekly, (each) => each.count);
  const pace = medianOf(weekly.map((each) => each.count));
  const biggest = weekly.reduce<(typeof weekly)[number] | null>(
    (best, each) => (best === null || each.count > best.count ? each : best),
    null,
  );
  const burst =
    biggest !== null && finished > 0 && biggest.count > finished * BURST_SHARE
      ? { week: biggest.from, share: biggest.count / finished }
      : null;
  const horizon = horizonOf(today);
  const last = points.at(-1) ?? { done: doneNow, scope: scopeNow };
  const projected =
    burst !== null || finished === 0
      ? null
      : Math.min(last.scope, Math.round(last.done + (pace * daysFrom(today, horizon)) / 7));
  return { points, pace, horizon, projected, burst };
};

export interface HeatCell {
  readonly day: string;
  /** Before today: drawn outlined and empty, not a button. */
  readonly past: boolean;
  readonly today: boolean;
  readonly weekend: boolean;
  readonly count: number;
  readonly level: 0 | 1 | 2 | 3 | 4 | 5;
}

/** The upper edges of levels 1 to 4; level 5 is everything above the last. */
export type HeatBins = readonly [number, number, number, number];

/** A window whose busiest day is at most this is drawn on the plain steps 1, 2, 3, 4. */
const PLAIN_BINS_MAX = 5;

/**
 * Five steps on a log scale of the window's own busiest day (spec v1.6): a quiet window and a bulk week both use every shade,
 * and only the days near the peak reach the darkest. Each edge is at least one above the one before.
 */
export const heatBins = (counts: readonly number[]): HeatBins => {
  const max = Math.max(0, ...counts);
  if (max <= PLAIN_BINS_MAX) return [1, 2, 3, 4];
  const edges = [1, 2, 3, 4].map((step) => Math.floor(max ** (step / 5)));
  for (let index = 0; index < edges.length; index++)
    edges[index] = Math.max(edges[index] ?? 0, index === 0 ? 1 : (edges[index - 1] ?? 0) + 1);
  return [edges[0] ?? 1, edges[1] ?? 2, edges[2] ?? 3, edges[3] ?? 4];
};

export const heatLevel = (count: number, bins: HeatBins): HeatCell['level'] =>
  count === 0
    ? 0
    : count <= bins[0]
      ? 1
      : count <= bins[1]
        ? 2
        : count <= bins[2]
          ? 3
          : count <= bins[3]
            ? 4
            : 5;

/** Six weeks of days from the Monday of today's week, each with its open tasks due, shaded on the window's own scale. */
export const heatCells = (rows: readonly DashRow[], today: string): readonly HeatCell[] => {
  const byDay = new Map<string, number>();
  for (const { counts } of rows)
    for (const each of counts.due) byDay.set(each.day, (byDay.get(each.day) ?? 0) + each.count);
  const monday = mondayOf(today);
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = addDays(monday, index);
    const past = day < today;
    return { day, index, past, count: past ? 0 : (byDay.get(day) ?? 0) };
  });
  const bins = heatBins(days.map((each) => each.count));
  return days.map(({ day, index, past, count }): HeatCell => ({
    day,
    past,
    today: day === today,
    weekend: index % 7 >= 5,
    count,
    level: heatLevel(count, bins),
  }));
};

/** The busiest day ahead, the first of equals; `null` when nothing is due. */
export const busiestDay = (cells: readonly HeatCell[]): HeatCell | null =>
  cells.reduce<HeatCell | null>(
    (best, cell) => (cell.count > 0 && (best === null || cell.count > best.count) ? cell : best),
    null,
  );

export interface PersonOverdue {
  /** `null`: given to nobody. */
  readonly assigneeId: string | null;
  readonly count: number;
}

/** Overdue tasks by person across the projects, most first, then by name in the reader's language. */
export const overdueByPerson = (
  rows: readonly DashRow[],
  nameOf: (assigneeId: string | null) => string,
  collator: Intl.Collator,
): readonly PersonOverdue[] => {
  const byPerson = new Map<string | null, number>();
  for (const { counts } of rows)
    for (const each of counts.overdue)
      byPerson.set(each.assigneeId, (byPerson.get(each.assigneeId) ?? 0) + each.count);
  return [...byPerson]
    .map(([assigneeId, count]) => ({ assigneeId, count }))
    .toSorted(
      (a, b) => b.count - a.count || collator.compare(nameOf(a.assigneeId), nameOf(b.assigneeId)),
    );
};

export const statusTotals = (rows: readonly DashRow[]): Record<DashboardStatusKind, number> => ({
  todo: sum(rows, ({ counts }) => counts.status.todo),
  doing: sum(rows, ({ counts }) => counts.status.doing),
  review: sum(rows, ({ counts }) => counts.status.review),
});

/** A stage's place in its project: its index among the stages by number, and how many there are. */
export interface CurrentStage {
  readonly stage: DashboardStage;
  readonly index: number;
  readonly of: number;
}

/**
 * The project's current stage among its stages: the one the overview names (by title and date), else the first open one; `null`
 * with no stage open.
 */
export const currentStageOf = ({ row, counts }: DashRow): CurrentStage | null => {
  const stages = counts.stages;
  const named = stages.findIndex(
    (stage) =>
      stage.closedOn === null && stage.title === row.stage && stage.dueOn === row.stageDueOn,
  );
  const index = named === -1 ? stages.findIndex((stage) => stage.closedOn === null) : named;
  const stage = stages[index];
  return stage === undefined ? null : { stage, index, of: stages.length };
};

type DueKind = 'stage' | 'project';

export interface DueEvent {
  readonly projectId: string;
  readonly kind: DueKind;
  /** The stage's title; the project's name for its own date. */
  readonly label: string;
  readonly day: string;
  /** Past its date and still open. */
  readonly overdue: boolean;
  readonly health: OverviewRow['health'];
  /** Open tasks under it: the stage's, or the project's. */
  readonly open: number;
}

/**
 * The dated stages and projects due within `range` days from today, and those already past their date and still open, overdue
 * first and then by day (spec v1.5 "Due in the next 14 days").
 */
export const dueEvents = (
  rows: readonly DashRow[],
  today: string,
  range: number,
): readonly DueEvent[] => {
  const last = addDays(today, range - 1);
  const events: DueEvent[] = [];
  for (const { row, counts } of rows) {
    if (row.health === 'done') continue;
    for (const stage of counts.stages) {
      if (stage.closedOn !== null || stage.dueOn === null || stage.dueOn > last) continue;
      events.push({
        projectId: row.projectId,
        kind: 'stage',
        label: stage.title,
        day: stage.dueOn,
        overdue: stage.dueOn < today,
        health: row.health,
        open: stage.openTasks,
      });
    }
    if (row.dueOn !== null && row.dueOn <= last) {
      events.push({
        projectId: row.projectId,
        kind: 'project',
        label: row.name,
        day: row.dueOn,
        overdue: row.dueOn < today,
        health: row.health,
        open: row.openItems,
      });
    }
  }
  return events.toSorted(
    (a, b) => Number(b.overdue) - Number(a.overdue) || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0),
  );
};

type MoveKind = 'late' | 'at_risk' | 'done';

/**
 * How many days after its due date a project finished, for a finish move (its day is the finish day as the reader's zone has
 * it); `null` for any other move, a finish on time or early, or a project with no due date. Screen and export both say it.
 */
export const daysFinishedLate = (row: OverviewRow, move: HealthMove): number | null => {
  if (move.kind !== 'done' || row.dueOn === null) return null;
  const late = daysFrom(row.dueOn, move.day);
  return late > 0 ? late : null;
};

export interface HealthMove {
  readonly projectId: string;
  readonly kind: MoveKind;
  /**
   * The day it happened: the day after the date that made it late; for at risk the day after its oldest overdue item's date,
   * or the day its stage or project came within the at-risk window; the day it finished.
   */
  readonly day: string;
}

/** The day a project's at-risk reason began, from its dates alone; `null` when the reason is not one dates can date. */
const riskSince = (row: OverviewRow, today: string): string | null => {
  const reason = row.reason;
  if (reason?.code === 'items_overdue') return addDays(reason.date, 1);
  if (reason?.code === 'stage_due_soon' || reason?.code === 'project_due_soon')
    return addDays(today, reason.days - AT_RISK_WINDOW_DAYS);
  return null;
};

/**
 * The day a project first held work, when its counts can tell: every task it has now was made within the history they hold,
 * so the first of those days is when its first task was made. `null` when older work is beyond that history (or no counts).
 * A move is never dated before it: a project made on Dec 3 with an item due Nov 28 became at risk on Dec 3, not Nov 29.
 */
const workSince = (row: OverviewRow, counts: DashboardProject): string | null => {
  const first = counts.created[0];
  if (first === undefined) return null;
  return sum(counts.created, (each) => each.count) >= row.totalItems ? first.day : null;
};

const latest = (day: string, floor: string | null): string =>
  floor !== null && floor > day ? floor : day;

/**
 * What changed this week that the dates can show (G0b: no daily snapshot): projects that became late since `since` (the date
 * that made them late is within the week), that became at risk since (spec v1.6: the reason's own date says when), and
 * projects finished since `since`. Moves back to On track need history.
 */
export const healthMoves = (
  rows: readonly DashRow[],
  today: string,
  since: string,
  dayOf: DayOfInstant,
): readonly HealthMove[] =>
  rows
    .flatMap(({ row, counts }): HealthMove[] => {
      const work = workSince(row, counts);
      if (row.health === 'late' && row.date !== null) {
        const became = latest(addDays(row.date, 1), work);
        return became >= since && became <= today
          ? [{ projectId: row.projectId, kind: 'late', day: became }]
          : [];
      }
      if (row.health === 'at_risk') {
        const reason = riskSince(row, today);
        const became = reason === null ? null : latest(reason, work);
        return became !== null && became >= since && became <= today
          ? [{ projectId: row.projectId, kind: 'at_risk', day: became }]
          : [];
      }
      if (row.health === 'done' && row.finishedAt !== null) {
        const day = dayOf(row.finishedAt);
        return day >= since ? [{ projectId: row.projectId, kind: 'done', day }] : [];
      }
      return [];
    })
    .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));

export interface ClosedStage {
  readonly projectId: string;
  readonly title: string;
  readonly day: string;
}

/** Stages closed since `since`, latest first. */
export const stagesClosedSince = (
  rows: readonly DashRow[],
  since: string,
): readonly ClosedStage[] =>
  rows
    .flatMap(({ row, counts }) =>
      counts.stages.flatMap((stage) =>
        stage.closedOn !== null && stage.closedOn >= since
          ? [{ projectId: row.projectId, title: stage.title, day: stage.closedOn }]
          : [],
      ),
    )
    .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));

export interface PlanCheck {
  readonly projectId: string;
  readonly kind: 'stage_after_project' | 'item_after_stage';
  readonly what: string;
  readonly whatDue: string;
  readonly limit: string;
  /** The stage's title, for an item after its stage. */
  readonly stage?: string;
  /** How many more of the same in the project. */
  readonly more: number;
}

/** Dates that cannot all be met: an open stage due after its project, an open task due after its stage. */
export const planChecks = (rows: readonly DashRow[]): readonly PlanCheck[] =>
  rows.flatMap(({ row, counts }): PlanCheck[] => {
    const projectDue = row.dueOn;
    const late =
      projectDue === null
        ? []
        : counts.stages.filter(
            (stage) => stage.closedOn === null && stage.dueOn !== null && stage.dueOn > projectDue,
          );
    const checks: PlanCheck[] = [];
    const first = late.at(-1);
    if (first?.dueOn != null && projectDue !== null)
      checks.push({
        projectId: row.projectId,
        kind: 'stage_after_project',
        what: first.title,
        whatDue: first.dueOn,
        limit: projectDue,
        more: late.length - 1,
      });
    const item = counts.lateForStage.first;
    if (item !== null)
      checks.push({
        projectId: row.projectId,
        kind: 'item_after_stage',
        what: `${item.key} ${item.title}`,
        whatDue: item.dueOn,
        limit: item.stageDueOn,
        stage: item.stage,
        more: counts.lateForStage.count - 1,
      });
    return checks;
  });

/** Open tasks with no date, by project, most first. */
export const undatedByProject = (
  rows: readonly DashRow[],
): readonly { readonly projectId: string; readonly name: string; readonly count: number }[] =>
  rows
    .filter(({ counts }) => counts.noDue > 0)
    .map(({ row, counts }) => ({ projectId: row.projectId, name: row.name, count: counts.noDue }))
    .toSorted((a, b) => b.count - a.count);

export type StageSegment = 'closed' | 'current' | 'to_come';

/** A project's stages as the progress widget draws them: closed, the current one, those to come. */
export const stageSegments = (dashRow: DashRow): readonly StageSegment[] => {
  const current = currentStageOf(dashRow);
  return dashRow.counts.stages.map((stage, index) =>
    stage.closedOn !== null ? 'closed' : index === current?.index ? 'current' : 'to_come',
  );
};
