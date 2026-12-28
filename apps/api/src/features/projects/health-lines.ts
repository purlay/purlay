/**
 * The lines of a project's recorded week as pure rules (dashboard v1.7 §1.2, D-375): a project's health judged on a day, the line a
 * change of it makes and what says it, and the lines of moved dates. What is read and written for them is `events.ts`.
 */
import {
  projectHealth,
  type HealthReason,
  type ProjectEventCause,
  type ProjectEventHealth,
  type ProjectEventKind,
  type ProjectFacts,
} from '@purlay/types';

/** What a write did to a project, which says why its health moved when it got better. */
export type ProjectTrigger =
  | {
      readonly kind: 'item';
      readonly itemId: string;
      /**
       * Its number in the project the line is written for: the one it had there for the project it left, which its row no longer
       * holds once it has moved (`null` for an item in no project).
       */
      readonly number: number | null;
      readonly container: boolean;
      /** Its state before and after: `null` for an item made or deleted. */
      readonly from: 'open' | 'done' | null;
      readonly to: 'open' | 'done' | null;
      /** Its due date moved: the two days, either `null` for a date set or cleared. */
      readonly due?: { readonly from: string | null; readonly to: string | null };
    }
  | { readonly kind: 'project_due'; readonly from: string | null; readonly to: string | null }
  | { readonly kind: 'archived' }
  | { readonly kind: 'restored' }
  | { readonly kind: 'date_check' };

/** One line to write, before its id, moment and project. */
export interface EventLine {
  readonly kind: ProjectEventKind;
  readonly fromHealth: ProjectEventHealth | null;
  readonly toHealth: ProjectEventHealth | null;
  readonly cause: ProjectEventCause | null;
  readonly causeRef: string | null;
  readonly fromDate: string | null;
  readonly toDate: string | null;
}

/** A project's health as judged on one day, with what the line about it names. */
export interface Judged {
  readonly health: ProjectEventHealth;
  readonly reason: HealthReason | null;
  /** The stage the reason names, by id; the item of `items_overdue` is looked up only when it is written. */
  readonly stageId: string | null;
  readonly dueOn: string | null;
}

/** The project's health on `day`: the overview's, with no work yet told apart (`groupOf` on the web). */
export const judge = (facts: ProjectFacts, day: string): Judged => {
  const health = projectHealth(facts, day);
  const empty = facts.tasks === 0 && health.health !== 'done' && health.reason === null;
  const reason = health.reason;
  const stageId =
    reason?.code === 'stage_overdue'
      ? (facts.openStages.find(
          (stage) => stage.title === reason.stage && stage.dueOn === reason.date,
        )?.id ?? null)
      : reason?.code === 'stage_due_soon'
        ? (health.currentStage?.id ?? null)
        : null;
  return { health: empty ? 'empty' : health.health, reason, stageId, dueOn: facts.dueOn };
};

const SEVERITY: Readonly<Record<ProjectEventHealth, number>> = {
  late: 2,
  at_risk: 1,
  on_track: 0,
  empty: 0,
  done: 0,
};

/** The rule that set a worse health, as a cause. */
const causeOfReason = (reason: HealthReason | null): ProjectEventCause | null => {
  switch (reason?.code) {
    case 'stage_overdue':
      return 'stage_overdue';
    case 'project_overdue':
      return 'project_overdue';
    case 'items_overdue':
      return 'item_overdue';
    case 'stage_due_soon':
      return 'stage_window';
    case 'project_due_soon':
      return 'project_window';
    // The log judges by dates alone (`projectFactsOf` reads no widened fact, D-382): neither rule is met there, and the log's
    // causes name none of them.
    case 'blocked_by_late':
    case 'short_of_time':
    case 'all_done':
    case undefined:
      return null;
  }
};

/** The change that made a health better: its cause and the item or stage it names. */
interface Clearing {
  readonly cause: ProjectEventCause | null;
  readonly ref: string | null;
}

const clearing = (cause: ProjectEventCause | null, ref: string | null = null): Clearing => ({
  cause,
  ref,
});

const causeOfTrigger = (trigger: ProjectTrigger, next: ProjectEventHealth): Clearing => {
  if (next === 'empty') return clearing('no_items');
  // A project's moved date has a line of its own with its two days (`dateLines`).
  if (trigger.kind === 'project_due') return clearing('due_moved');
  if (trigger.kind !== 'item') return clearing(null);
  if (trigger.from === 'open' && trigger.to === 'done')
    return clearing(trigger.container ? 'stage_closed' : 'items_done', trigger.itemId);
  if (trigger.from === 'done' && trigger.to === 'open')
    return clearing('item_reopened', trigger.itemId);
  if (trigger.due === undefined) return clearing(null);
  // A stage's or a task's moved date has a line of its own with its two days (`dateLines`): the health line names whose it was.
  return clearing('due_moved', trigger.itemId);
};

/**
 * The line a change of health makes, or none when the health stayed: a finish when it became done, a reopen when it left done,
 * else a change; its cause is the rule behind a worse health, or the change that cleared a better one.
 */
export const healthLine = (
  previous: ProjectEventHealth,
  next: Judged,
  trigger: ProjectTrigger,
): EventLine | null => {
  if (previous === next.health) return null;
  // Between no work yet and on track nothing is news: neither needs a decision.
  const calm = (health: ProjectEventHealth): boolean => health === 'on_track' || health === 'empty';
  if (calm(previous) && calm(next.health)) return null;
  const kind: ProjectEventKind =
    next.health === 'done' ? 'finished' : previous === 'done' ? 'reopened' : 'health_changed';
  // A finish and a reopen are said by what did them; a health that got worse otherwise by the rule behind it.
  const worse = kind === 'health_changed' && SEVERITY[next.health] > SEVERITY[previous];
  const { cause, ref } = worse
    ? clearing(causeOfReason(next.reason), next.stageId)
    : causeOfTrigger(trigger, next.health);
  return {
    kind,
    fromHealth: previous,
    toHealth: next.health,
    cause,
    causeRef: ref,
    // A moved date's days are on its own line (`dateLines`), never on the health it moved.
    fromDate: null,
    // A finish keeps the date it was due by, so its days late survive a later move of the date.
    toDate: kind === 'finished' ? next.dueOn : null,
  };
};

/**
 * Whether a date moved: it had one and now has another, or none. A first date is set, not moved, and is no news to the week:
 * planning a project sets every date once, and a "moved from none" line each would bury the real moves (r5 PM 1).
 */
const movedFrom = (from: string | null, to: string | null): boolean => from !== null && from !== to;

/** The lines a write's dates make, whatever the health did: a project's, a stage's or a task's due date moved. */
export const dateLines = (trigger: ProjectTrigger): readonly EventLine[] => {
  const moved = (
    kind: 'due_moved' | 'stage_due_moved' | 'item_due_moved',
    from: string | null,
    to: string | null,
    ref: string | null,
  ): EventLine => ({
    kind,
    fromHealth: null,
    toHealth: null,
    cause: null,
    causeRef: ref,
    fromDate: from,
    toDate: to,
  });
  if (trigger.kind === 'project_due' && movedFrom(trigger.from, trigger.to))
    return [moved('due_moved', trigger.from, trigger.to, null)];
  if (
    trigger.kind === 'item' &&
    trigger.due !== undefined &&
    movedFrom(trigger.due.from, trigger.due.to)
  )
    return [
      moved(
        trigger.container ? 'stage_due_moved' : 'item_due_moved',
        trigger.due.from,
        trigger.due.to,
        trigger.itemId,
      ),
    ];
  return [];
};

/** What a write did to a project: everything it did there, in the order it was done. */
export type ProjectTriggers = readonly [ProjectTrigger, ...ProjectTrigger[]];

/**
 * Which of a write's changes its health line is said by: of many, the last that did what the line says, a finish for one that
 * finished and a reopen for one that reopened, else the last that clears anything.
 */
export const saidBy = (
  previous: ProjectEventHealth,
  next: ProjectEventHealth,
  triggers: ProjectTriggers,
): ProjectTrigger => {
  const turned =
    (from: 'open' | 'done', to: 'open' | 'done') =>
    (trigger: ProjectTrigger): boolean =>
      trigger.kind === 'item' && trigger.from === from && trigger.to === to;
  const wanted =
    next === 'done'
      ? turned('open', 'done')
      : previous === 'done'
        ? turned('done', 'open')
        : (trigger: ProjectTrigger): boolean => causeOfTrigger(trigger, next).cause !== null;
  return triggers.findLast(wanted) ?? triggers.at(-1) ?? triggers[0];
};
