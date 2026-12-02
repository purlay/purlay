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
  addDays,
  mondayOf,
  type DashboardProject,
  type DashboardStage,
  type DashboardStatusKind,
  type OverviewRow,
  type ProjectDashboard,
} from '@purlay/types';
import { daysFrom } from '../health-words';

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
export const hasNoWork = (row: OverviewRow): boolean =>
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

/** The projects the lead and type filters keep: what the KPI strip and the health widget count. */
export const scoped = (rows: readonly DashRow[], filters: DashboardFilters): readonly DashRow[] =>
  rows.filter(
    ({ row, counts }) =>
      (filters.lead === null || row.leadId === filters.lead) &&
      (filters.type === null || counts.templateName === filters.type),
  );

/** And the health filter: what every other widget reads. */
export const narrowed = (rows: readonly DashRow[], filters: DashboardFilters): readonly DashRow[] =>
  scoped(rows, filters).filter(
    ({ row }) => filters.health === null || groupOf(row) === filters.health,
  );

const sum = <T>(list: readonly T[], pick: (each: T) => number): number =>
  list.reduce((total, each) => total + pick(each), 0);

export interface HealthCounts {
  readonly late: number;
  readonly at_risk: number;
  readonly on_track: number;
  readonly empty: number;
  readonly done: number;
}

export const healthCounts = (rows: readonly DashRow[]): HealthCounts => {
  const counts = { late: 0, at_risk: 0, on_track: 0, empty: 0, done: 0 };
  for (const { row } of rows) counts[groupOf(row)] += 1;
  return counts;
};

/** The calendar day of an instant in the viewer's zone (`format.isoDay`). */
export type DayOfInstant = (instant: string) => string;

export interface Kpis {
  readonly active: number;
  readonly health: HealthCounts;
  /** Projects finished in the viewer's month, and the one finished last. */
  readonly doneThisMonth: number;
  readonly lastDone: { readonly name: string; readonly day: string } | null;
  readonly overdue: number;
}

export const kpis = (rows: readonly DashRow[], today: string, dayOf: DayOfInstant): Kpis => {
  const health = healthCounts(rows);
  const month = today.slice(0, 7);
  const finished = rows
    .flatMap(({ row }) =>
      row.health === 'done' && row.finishedAt !== null
        ? [{ name: row.name, day: dayOf(row.finishedAt) }]
        : [],
    )
    .filter((each) => each.day.slice(0, 7) === month)
    .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return {
    active: rows.length - health.done,
    health,
    doneThisMonth: finished.length,
    lastDone: finished[0] ?? null,
    overdue: sum(rows, ({ row }) => row.overdueItems),
  };
};

/** Tasks counted on days from `from` (inclusive) on. */
const countFrom = (days: readonly { day: string; count: number }[], from: string): number =>
  sum(
    days.filter((each) => each.day >= from),
    (each) => each.count,
  );

/** Tasks finished in the week reviewed: since the start of the viewer's day seven days ago. */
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
  /** Tasks a week at the last four weeks' average. */
  readonly pace: number;
  /** The day the projection runs to: the end of the quarter, or of the next when this one ends within a week. */
  readonly horizon: string;
  /** Done by the horizon at this pace, never past the scope. */
  readonly projected: number;
}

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
  const recent = points
    .slice(-4)
    .flatMap((point) => (point.finished === null ? [] : [point.finished]));
  const pace = recent.length === 0 ? 0 : Math.round(sum(recent, (each) => each) / recent.length);
  const horizon = horizonOf(today);
  const last = points.at(-1) ?? { done: doneNow, scope: scopeNow };
  const projected = Math.min(
    last.scope,
    Math.round(last.done + (pace * daysFrom(today, horizon)) / 7),
  );
  return { points, pace, horizon, projected };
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

/** The calendar's six levels: 0, 1–2, 3–5, 6–8, 9–11, 12 and more (spec v1.5 §3). */
export const heatLevel = (count: number): HeatCell['level'] =>
  count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 8 ? 3 : count <= 11 ? 4 : 5;

/** Six weeks of days from the Monday of today's week, each with its open tasks due. */
export const heatCells = (rows: readonly DashRow[], today: string): readonly HeatCell[] => {
  const byDay = new Map<string, number>();
  for (const { counts } of rows)
    for (const each of counts.due) byDay.set(each.day, (byDay.get(each.day) ?? 0) + each.count);
  const monday = mondayOf(today);
  return Array.from({ length: 42 }, (_, index): HeatCell => {
    const day = addDays(monday, index);
    const past = day < today;
    const count = past ? 0 : (byDay.get(day) ?? 0);
    return {
      day,
      past,
      today: day === today,
      weekend: index % 7 >= 5,
      count,
      level: heatLevel(count),
    };
  });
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

export type DueKind = 'stage' | 'project';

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

export type MoveKind = 'late' | 'done';

export interface HealthMove {
  readonly projectId: string;
  readonly kind: MoveKind;
  /** The day it happened: the day after the date that made it late, or the day it finished. */
  readonly day: string;
}

/**
 * What changed this week that the dates can show (G0b: no daily snapshot): projects that became late since `since` (the date
 * that made them late is within the week) and projects finished since `since`. Moves into and out of At risk need history.
 */
export const healthMoves = (
  rows: readonly DashRow[],
  today: string,
  since: string,
  dayOf: DayOfInstant,
): readonly HealthMove[] =>
  rows
    .flatMap(({ row }): HealthMove[] => {
      if (row.health === 'late' && row.date !== null) {
        const became = addDays(row.date, 1);
        return became >= since && became <= today
          ? [{ projectId: row.projectId, kind: 'late', day: became }]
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
