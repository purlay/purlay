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
 * past) → **At risk** (an open task is past its date; an open item waits on an overdue item of another project, of no project
 * or of an archived one; the current stage — else the project, when no open stage has a date — holds more estimated work than
 * working time before its date; or it is due within `AT_RISK_WINDOW_DAYS` and still open) → **On track** (design §6.15).
 *
 * Besides the reason, `cause` names what one blocked item waits on (the chain whose last step is the most days late), on an On
 * track row too: information, never a rule.
 */

/** How far ahead a stage or a project due soon makes it at risk: a week, the rhythm of the meeting that reads it. */
export const AT_RISK_WINDOW_DAYS = 7;

/** A working day, as `short_of_time` assumes it and its words say (design §6.15): eight hours. */
export const WORKDAY_MINUTES = 480;

/** The blocked items per project whose chains the overview's `detail=cause` reads: those whose first blocker is due earliest. */
export const BLOCKED_ITEMS_READ_MAX = 20;

/** The steps one blocker chain is followed through before it stops (design §6.15). */
export const BLOCKER_CHAIN_MAX = 5;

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
  /** The work left below it (`workLeft`). */
  readonly work: WorkLeft;
}

/**
 * What is left of the work in a scope, a stage or the project, by design §6.14's rule (`workLeft`): the remaining of the open
 * work that counts, how many open items count with an estimate or a set remaining and how many without, and how many people hold
 * the time left (at least one).
 */
export interface WorkLeft {
  readonly remainingMinutes: number;
  readonly estimatedOpen: number;
  readonly unestimatedOpen: number;
  readonly peopleWithWork: number;
}

/** No work left, and nothing estimated: a scope with no open work. */
export const NO_WORK_LEFT: WorkLeft = {
  remainingMinutes: 0,
  estimatedOpen: 0,
  unestimatedOpen: 0,
  peopleWithWork: 1,
};

/** An item as `workLeft` reads it. */
export interface WorkNode {
  readonly id: string;
  readonly parentId: string | null;
  /** A stage, an epic, a milestone: never work, its own estimate never counted. */
  readonly container: boolean;
  readonly state: 'open' | 'done';
  readonly estimateMinutes: number | null;
  readonly remainingMinutes: number | null;
  readonly assigneeId: string | null;
}

/** An item of a blocker chain, with its project's name; `null` for an item in no project. */
export interface BlockerStep {
  readonly id: string;
  readonly title: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectArchived: boolean;
  readonly dueOn: string | null;
}

/** An open blocked item of the project and its chain: each step the open blocker of the one before due first, at most five. */
export interface BlockedChain {
  readonly item: { readonly id: string; readonly title: string; readonly dueOn: string | null };
  readonly steps: readonly BlockerStep[];
}

/** The open cross-project blocker due first of a project, and the item of the project it blocks. */
export interface CrossProjectBlocker {
  readonly item: { readonly id: string; readonly title: string };
  readonly blocker: BlockerStep;
}

/** What one blocked item waits on: the last step of its chain, how many steps before it, and its days late (negative: left). */
export interface HealthCause {
  readonly item: { readonly id: string; readonly title: string };
  readonly blocker: BlockerStep;
  readonly via: number;
  /** Today less the blocker's date: positive is late; `null` when it has none. */
  readonly daysLate: number | null;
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
  /** Its work left, every open item counted (`workLeft`). */
  readonly work: WorkLeft;
  /**
   * Its open items blocked by an open item of another project — of no project, or of an archived one, too — counted per the
   * blocker's date; complete, never cut. Undated blockers are not counted: they are never late.
   */
  readonly crossProjectBlockerDueDates: readonly DatedCount[];
  /** Of those, the blocker due first (undated last, then by id), with the item it blocks: what `blocked_by_late` names. */
  readonly firstCrossProjectBlocker: CrossProjectBlocker | null;
  /** The chains of at most `BLOCKED_ITEMS_READ_MAX` blocked items, read only for `cause`; empty when not read. */
  readonly blockedBy: readonly BlockedChain[];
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
  | {
      readonly code: 'blocked_by_late';
      /** The project's item that waits, the item it waits on and that one's project (`null`: in no project). */
      readonly item: string;
      readonly blocker: string;
      readonly project: string | null;
      /** Whether the blocker's project is archived. */
      readonly archived: boolean;
      readonly days: number;
    }
  | {
      readonly code: 'short_of_time';
      readonly scope: 'stage' | 'project';
      /** The current stage's title, `null` when the project is the scope. */
      readonly stage: string | null;
      readonly needMinutes: number;
      readonly haveMinutes: number;
      /** Open items in scope with no estimate, said beside the hours and never counted as none. */
      readonly unestimated: number;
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
  /** What one blocked item waits on, when chains were read and one is blocked; on any health. */
  readonly cause: HealthCause | null;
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

/** Monday to Friday from `from` to `to`, both counted, no holidays (design §6.15); none when `to` is before `from`. */
export const workingDays = (from: string, to: string): number => {
  const span = daysBetween(from, to) + 1;
  if (span <= 0) return 0;
  // Whole weeks hold five each; the days left over are counted one by one from `from`'s weekday (0 is Sunday).
  const start = new Date(utcDay(from)).getUTCDay();
  let days = Math.floor(span / 7) * 5;
  for (let offset = 0; offset < span % 7; offset += 1) {
    const weekday = (start + offset) % 7;
    if (weekday !== 0 && weekday !== 6) days += 1;
  }
  return days;
};

const hasTime = (node: WorkNode): boolean =>
  node.estimateMinutes !== null || node.remainingMinutes !== null;

/**
 * The work left in a scope (design §6.14): the open work counts its remaining — set by hand, else its estimate — where it is the
 * estimate that counts: a leaf; or a parent none of whose sub-tasks has an estimate or a set remaining, whose own guess then
 * stands for them. A parent's own guess is never added to its sub-tasks'. A container is never work. An open leaf with no
 * estimate, under no parent that stands for it, is unestimated, never zero work.
 */
export const workLeft = (nodes: readonly WorkNode[]): WorkLeft => {
  const work = nodes.filter((node) => !node.container);
  const timedChildren = new Set<string>();
  const parents = new Set<string>();
  for (const node of work) {
    if (node.parentId === null) continue;
    parents.add(node.parentId);
    if (hasTime(node)) timedChildren.add(node.parentId);
  }
  const byId = new Map(work.map((node) => [node.id, node]));
  // A parent stands for its sub-tasks when none of them is estimated and it is.
  const standsFor = (parentId: string | null): boolean => {
    const parent = parentId === null ? undefined : byId.get(parentId);
    return parent !== undefined && hasTime(parent) && !timedChildren.has(parent.id);
  };
  let remainingMinutes = 0;
  let estimatedOpen = 0;
  let unestimatedOpen = 0;
  const people = new Set<string>();
  for (const node of work) {
    if (node.state !== 'open') continue;
    if (hasTime(node) && !timedChildren.has(node.id)) {
      const left = node.remainingMinutes ?? node.estimateMinutes ?? 0;
      remainingMinutes += left;
      estimatedOpen += 1;
      if (left > 0 && node.assigneeId !== null) people.add(node.assigneeId);
    } else if (!hasTime(node) && !parents.has(node.id) && !standsFor(node.parentId)) {
      unestimatedOpen += 1;
    }
  }
  return {
    remainingMinutes,
    estimatedOpen,
    unestimatedOpen,
    peopleWithWork: Math.max(1, people.size),
  };
};

/** The date order: the earlier first, the undated last. */
const byDate = (a: string | null, b: string | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
};

/**
 * The cause (design §6.15): of the chains read, the one whose last step is the most days late (the undated last), then the
 * blocked item due first, then by its id.
 */
const causeOf = (chains: readonly BlockedChain[], today: string): HealthCause | null => {
  let picked: { readonly chain: BlockedChain; readonly last: BlockerStep } | null = null;
  for (const chain of chains) {
    const last = chain.steps.at(-1);
    if (last === undefined) continue;
    const order =
      picked === null
        ? -1
        : byDate(last.dueOn, picked.last.dueOn) ||
          byDate(chain.item.dueOn, picked.chain.item.dueOn) ||
          (chain.item.id < picked.chain.item.id ? -1 : 1);
    if (order < 0) picked = { chain, last };
  }
  if (picked === null) return null;
  return {
    item: { id: picked.chain.item.id, title: picked.chain.item.title },
    blocker: picked.last,
    via: picked.chain.steps.length - 1,
    daysLate: picked.last.dueOn === null ? null : daysBetween(picked.last.dueOn, today),
  };
};

/** `blocked_by_late`, when an open item waits on an overdue item of another project (the complete count says whether). */
const lateBlockerReason = (facts: ProjectFacts, today: string): HealthReason | null => {
  const late = facts.crossProjectBlockerDueDates.some((dated) => dated.dueOn < today);
  const first = facts.firstCrossProjectBlocker;
  if (!late || first?.blocker.dueOn == null) return null;
  return {
    code: 'blocked_by_late',
    item: first.item.title,
    blocker: first.blocker.title,
    project: first.blocker.projectName,
    archived: first.blocker.projectArchived,
    days: daysBetween(first.blocker.dueOn, today),
  };
};

/** `short_of_time`, when the scope holds more estimated work than its people's working days before its date. */
const shortOfTimeReason = (
  scope: { readonly stage: StageFacts | null; readonly dueOn: string; readonly work: WorkLeft },
  today: string,
): HealthReason | null => {
  const { work } = scope;
  if (work.estimatedOpen === 0) return null;
  const haveMinutes = workingDays(today, scope.dueOn) * WORKDAY_MINUTES * work.peopleWithWork;
  if (work.remainingMinutes <= haveMinutes) return null;
  return {
    code: 'short_of_time',
    scope: scope.stage === null ? 'project' : 'stage',
    stage: scope.stage?.title ?? null,
    needMinutes: work.remainingMinutes,
    haveMinutes,
    unestimated: work.unestimatedOpen,
  };
};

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
  const shared = {
    currentStage,
    openItems: facts.openTasks,
    overdueItems,
    finishedAt: null,
    cause: causeOf(facts.blockedBy, today),
  };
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
  const blocked = lateBlockerReason(facts, today);
  if (blocked !== null) return withDate('at_risk', blocked, settledDate);
  // The scope of the time left: the current stage when it has a date, else the project by its own.
  const scope =
    currentStage?.dueOn != null
      ? { stage: currentStage, dueOn: currentStage.dueOn, work: currentStage.work }
      : facts.dueOn !== null
        ? { stage: null, dueOn: facts.dueOn, work: facts.work }
        : null;
  const short = scope === null ? null : shortOfTimeReason(scope, today);
  if (short !== null && scope !== null) return withDate('at_risk', short, scope.dueOn);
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
