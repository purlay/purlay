/**
 * A project's health (D-364): late, at risk, on track or done, derived from its dates and its items' state by this one
 * function, against the viewer's date, and never stored or set by hand. The API builds the overview with it and the web
 * marks an overdue row with `isOverdue`, so the two cannot disagree. Pure: no clock, dates are `YYYY-MM-DD` strings read
 * as UTC days.
 *
 * **Work** is what holds no others, tasks and sub-tasks: a container (a stage, an epic, a milestone) is never counted as work,
 * so every open count said or shown is of tasks (`tasks`, `openTasks`). Whether a project is done still reads every item: a
 * stage left open is a gate not passed.
 *
 * First match wins: **Done** (at least one item, every item done) → **Late** (an open stage's date or the project's is
 * past) → **At risk** (an open task is past its date, or the current stage — else the project, when no open stage has a
 * date — is due within `AT_RISK_WINDOW_DAYS` and still open) → **On track**.
 */

/** How far ahead a stage or a project due soon makes it at risk: a week, the rhythm of the meeting that reads it. */
export const AT_RISK_WINDOW_DAYS = 7;

export type Health = 'late' | 'at_risk' | 'on_track' | 'done';

/** An open container ("stage") of a project, with how many of its children are open. */
export interface StageFacts {
  readonly id: string;
  /** Its number in the project: the order it was made in, where `createdAt` cannot tell (a template makes its stages at once). */
  readonly number: number;
  readonly title: string;
  readonly dueOn: string | null;
  readonly createdAt: string;
  readonly openChildren: number;
}

/** How many open non-container items fall due on one date. */
export interface DatedCount {
  readonly dueOn: string;
  readonly count: number;
}

/** What the overview reads of one project, aggregate-shaped: one grouped statement gives it. */
export interface ProjectFacts {
  readonly dueOn: string | null;
  /** Every item, containers included. */
  readonly items: number;
  /** Open items, containers included. */
  readonly openItems: number;
  /** Its work: every item that holds no others. */
  readonly tasks: number;
  /** Its open work: open items that hold no others. */
  readonly openTasks: number;
  /** Open non-container items with a date, counted per date. */
  readonly openTaskDueDates: readonly DatedCount[];
  /** Open containers. */
  readonly openStages: readonly StageFacts[];
  /**
   * The open non-container item with a date due first (ties: made first), or none: when its date is past it is the overdue item
   * the words name (design §6.26). Whichever day it is, so the facts do not depend on the viewer's today.
   */
  readonly firstOpenTask: { readonly title: string; readonly dueOn: string } | null;
  /** The latest moment any of its items reached done, or none: when every item is done, when the project was finished. */
  readonly lastCompletedAt: string | null;
}

/** The rule that set the health, with the values its words need. */
export type HealthReason =
  | {
      readonly code: 'stage_overdue';
      readonly stage: string;
      readonly date: string;
      /** Its open items, at both levels below it: tasks, since a container sits only at the top. */
      readonly open: number;
    }
  | { readonly code: 'project_overdue'; readonly date: string }
  | {
      readonly code: 'items_overdue';
      readonly count: number;
      /** The earliest date of those missed, and the title of the item due then (ties: made first); `null` when not known. */
      readonly date: string;
      readonly title: string | null;
    }
  | {
      readonly code: 'stage_due_soon';
      readonly stage: string;
      readonly days: number;
      readonly open: number;
    }
  | { readonly code: 'project_due_soon'; readonly days: number; readonly open: number }
  | { readonly code: 'all_done' };

export interface ProjectHealth {
  readonly health: Health;
  readonly reason: HealthReason | null;
  readonly currentStage: StageFacts | null;
  /** The date that set the health: the earliest missed date when late, else the current stage's, else the project's. */
  readonly date: string | null;
  /** Today less `date`: positive is late, negative is days left; absent with no date, and for a project that is done. */
  readonly daysOver: number | null;
  /** Its open work: open items that hold no others (`openTasks`). */
  readonly openItems: number;
  /** Open non-container items due before today. */
  readonly overdueItems: number;
  /** When a project that is done was finished, its last item's finish (design §6.26); `null` for any other. */
  readonly finishedAt: string | null;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

const utcDay = (value: string): number => {
  const [, year, month, day] = ISO_DATE.exec(value) ?? [];
  return Date.UTC(Number(year), Number(month) - 1, Number(day));
};

/** `YYYY-MM-DD` naming a real calendar day: `2026-02-30` and `2026-1-1` are not dates. */
export const isIsoDate = (value: string): boolean => {
  if (!ISO_DATE.test(value)) return false;
  return new Date(utcDay(value)).toISOString().slice(0, 10) === value;
};

/** Whole days from `from` to `to`: positive when `to` is later. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((utcDay(to) - utcDay(from)) / DAY_MS);

/** An item is overdue when it is open and its date is before today; one due today is not. */
export const isOverdue = (
  item: { readonly state: 'open' | 'done'; readonly dueOn: string | null },
  today: string,
): boolean => item.state === 'open' && item.dueOn !== null && item.dueOn < today;

const byCreation = (a: StageFacts, b: StageFacts): number =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.number - b.number;

/** The open stage due first (ties: made first); with no dated open stage, the one made first; none without one. */
const currentStageOf = (stages: readonly StageFacts[]): StageFacts | null => {
  const dated = stages.filter((stage) => stage.dueOn !== null);
  const candidates = dated.length > 0 ? dated : stages;
  const sorted = [...candidates].sort((a, b) => {
    if (a.dueOn !== b.dueOn) return (a.dueOn ?? '') < (b.dueOn ?? '') ? -1 : 1;
    return byCreation(a, b);
  });
  return sorted[0] ?? null;
};

/** The earliest missed date and what missed it: a stage before the project when they missed the same day. */
type MissReason = Extract<HealthReason, { readonly code: 'stage_overdue' | 'project_overdue' }>;

const earliestMiss = (facts: ProjectFacts, today: string): MissReason | null => {
  const missedStages = facts.openStages
    .filter((stage): stage is StageFacts & { dueOn: string } => stage.dueOn !== null)
    .filter((stage) => stage.dueOn < today)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : byCreation(a, b)));
  const firstStage = missedStages[0];
  const projectMissed = facts.dueOn !== null && facts.dueOn < today ? facts.dueOn : null;
  if (firstStage !== undefined && (projectMissed === null || firstStage.dueOn <= projectMissed)) {
    return {
      code: 'stage_overdue',
      stage: firstStage.title,
      date: firstStage.dueOn,
      open: firstStage.openChildren,
    };
  }
  return projectMissed === null ? null : { code: 'project_overdue', date: projectMissed };
};

const inWindow = (dueOn: string, today: string): boolean => {
  const days = daysBetween(today, dueOn);
  return days >= 0 && days <= AT_RISK_WINDOW_DAYS;
};

export const projectHealth = (facts: ProjectFacts, today: string): ProjectHealth => {
  const currentStage = currentStageOf(facts.openStages);
  const overdueItems = facts.openTaskDueDates
    .filter((dated) => dated.dueOn < today)
    .reduce((sum, dated) => sum + dated.count, 0);
  const shared = { currentStage, openItems: facts.openTasks, overdueItems, finishedAt: null };
  const settledDate = currentStage?.dueOn ?? facts.dueOn;
  const withDate = (
    health: Health,
    reason: HealthReason | null,
    date: string | null,
  ): ProjectHealth => ({
    health,
    reason,
    date,
    daysOver: date === null ? null : daysBetween(date, today),
    ...shared,
  });

  if (facts.items > 0 && facts.openItems === 0) {
    return {
      health: 'done',
      reason: { code: 'all_done' },
      date: facts.dueOn,
      daysOver: null,
      ...shared,
      finishedAt: facts.lastCompletedAt,
    };
  }
  const miss = earliestMiss(facts, today);
  if (miss !== null) {
    return withDate('late', miss, miss.date);
  }
  if (overdueItems > 0) {
    // The earliest missed date, from the counts; the open item due first is due then, so its title is the one named.
    const date = facts.openTaskDueDates
      .map((dated) => dated.dueOn)
      .reduce((earliest, dueOn) => (dueOn < earliest ? dueOn : earliest));
    const first = facts.firstOpenTask;
    const reason: HealthReason = {
      code: 'items_overdue',
      count: overdueItems,
      date,
      title: first !== null && first.dueOn === date ? first.title : null,
    };
    return withDate('at_risk', reason, settledDate);
  }
  if (currentStage?.dueOn != null) {
    if (inWindow(currentStage.dueOn, today)) {
      const reason: HealthReason = {
        code: 'stage_due_soon',
        stage: currentStage.title,
        days: daysBetween(today, currentStage.dueOn),
        open: currentStage.openChildren,
      };
      return withDate('at_risk', reason, currentStage.dueOn);
    }
  } else if (facts.dueOn !== null && facts.openItems > 0 && inWindow(facts.dueOn, today)) {
    const reason: HealthReason = {
      code: 'project_due_soon',
      days: daysBetween(today, facts.dueOn),
      open: facts.openTasks,
    };
    return withDate('at_risk', reason, facts.dueOn);
  }
  return withDate('on_track', null, settledDate);
};
