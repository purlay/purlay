/**
 * What the summary above a project's List and Board counts (G1.density, dashboard spec v1.7 §8) beside the head's progress and the
 * Overdue filter's number, which it is given: the work in each of the project's statuses, the open work due from today to the
 * week's Sunday, and the current stage's place among the stages. Work is what the head counts (`isWork`): a task or a sub-task,
 * never a stage.
 *
 * Counted whole once, then from the rows a patch told (D-369), so a status changed among 5 000 items weighs two rows, not 5 000.
 */
import { useMemo, useRef } from 'react';
import { addDays, mondayOf, type ProjectDetail, type SnapshotItem } from '@purlay/types';
import { rowChangesBetween } from '../project-store';
import { isContainer, stageType } from '../project-work';

interface StagePlace {
  /** The current stage's place among the stages by number, from 1; all of them once every stage is closed. */
  readonly at: number;
  readonly of: number;
}

export interface WorkSummary {
  /** The work in each status, in the order of the project's `statuses`. */
  readonly byStatus: readonly number[];
  /** The open work due today or later this week, up to its Sunday; work past its date is overdue, not due. */
  readonly dueThisWeek: number;
  /** `null` where the project has no stage, or holds epics or milestones instead. */
  readonly stage: StagePlace | null;
}

const DAYS_TO_SUNDAY = 6;

/** The Sunday of the ISO week a day is in: the week the dashboard's calendar reads. */
export const weekEndOf = (day: string): string => addDays(mondayOf(day), DAYS_TO_SUNDAY);

interface Rules {
  readonly placeOf: ReadonlyMap<string, number>;
  readonly containers: ReadonlySet<string>;
  readonly today: string;
  readonly sunday: string;
}

const rulesOf = (project: ProjectDetail, today: string): Rules => ({
  placeOf: new Map(project.statuses.map((status, at) => [status.id, at])),
  containers: new Set(project.types.filter((type) => type.contains).map((type) => type.id)),
  today,
  sunday: weekEndOf(today),
});

interface Counts {
  readonly byStatus: number[];
  dueThisWeek: number;
}

/** Adds an item's weight to the counts, `sign` 1 to add it and -1 to take it out. */
const weigh = (counts: Counts, rules: Rules, item: SnapshotItem, sign: 1 | -1): void => {
  if (rules.containers.has(item.typeId)) return;
  const place = rules.placeOf.get(item.statusId);
  if (place !== undefined) counts.byStatus[place] = (counts.byStatus[place] ?? 0) + sign;
  if (
    item.state === 'open' &&
    item.dueOn !== null &&
    item.dueOn >= rules.today &&
    item.dueOn <= rules.sunday
  )
    counts.dueThisWeek += sign;
};

const isTopStage = (project: ProjectDetail, item: SnapshotItem): boolean =>
  item.parentId === null && isContainer(project, item);

const stagePlaceOf = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  currentId: string | undefined,
): StagePlace | null => {
  if (stageType(project)?.glyph !== 'stage') return null;
  const stages = items
    .filter((item) => isTopStage(project, item))
    .toSorted((a, b) => a.number - b.number);
  if (stages.length === 0) return null;
  const index = stages.findIndex((stage) => stage.id === currentId && stage.state === 'open');
  return { at: index === -1 ? stages.length : index + 1, of: stages.length };
};

const sameSummary = (a: WorkSummary, b: WorkSummary): boolean =>
  a.dueThisWeek === b.dueThisWeek &&
  a.stage?.at === b.stage?.at &&
  a.stage?.of === b.stage?.of &&
  a.byStatus.length === b.byStatus.length &&
  a.byStatus.every((count, at) => count === b.byStatus[at]);

/** The summary counted whole. `currentId` is the head's current stage (`currentStageOf`), so the two never name different ones. */
export const summaryOf = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  today: string,
  currentId: string | undefined,
): WorkSummary => {
  const rules = rulesOf(project, today);
  const counts: Counts = { byStatus: project.statuses.map(() => 0), dueThisWeek: 0 };
  for (const item of items) weigh(counts, rules, item, 1);
  return { ...counts, stage: stagePlaceOf(project, items, currentId) };
};

interface Kept {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  readonly today: string;
  readonly currentId: string | undefined;
  readonly summary: WorkSummary;
}

/**
 * The summary as the screen holds the items: from the last count, the rows a patch replaced weighed again; counted whole for
 * anything else (a read, a row added, another project or day). The stages are walked again only when the current stage or a
 * stage at the top changed. The same numbers keep the same object, so the strip is drawn again only when one moves.
 */
export const useWorkSummary = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  today: string,
  currentId: string | undefined,
): WorkSummary => {
  const kept = useRef<Kept | null>(null);
  return useMemo(() => {
    const was = kept.current;
    const told =
      was !== null && was.project === project && was.today === today
        ? rowChangesBetween(was.items, items)
        : undefined;
    let summary: WorkSummary;
    if (was === null || told === undefined) summary = summaryOf(project, items, today, currentId);
    else {
      const rules = rulesOf(project, today);
      const counts: Counts = {
        byStatus: [...was.summary.byStatus],
        dueThisWeek: was.summary.dueThisWeek,
      };
      for (const change of told) {
        weigh(counts, rules, change.was, -1);
        weigh(counts, rules, change.now, 1);
      }
      const stagesMoved =
        was.currentId !== currentId ||
        told.some((change) => isTopStage(project, change.was) || isTopStage(project, change.now));
      const stage = stagesMoved ? stagePlaceOf(project, items, currentId) : was.summary.stage;
      const next: WorkSummary = { ...counts, stage };
      summary = sameSummary(next, was.summary) ? was.summary : next;
    }
    kept.current = { project, items, today, currentId, summary };
    return summary;
  }, [project, items, today, currentId]);
};
