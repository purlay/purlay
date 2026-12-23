/**
 * The queue's text, and the stage of every issue it writes to the board.
 *
 * Pure: `queue.ts` fetches, prints this and applies it.
 */
import {
  byPriority,
  idleDays,
  isEpic,
  lowestVersion,
  stageOf,
  type BoardIssue,
  type Stage,
} from './board-rules';
import { isPastItsDay } from './flaky';

/** A claim nobody has touched for this long is flagged: it may be abandoned, not just slow. */
const IDLE_FLAG_DAYS = 14;

const open = (issues: readonly BoardIssue[]): BoardIssue[] =>
  issues.filter((i) => i.state === 'OPEN' && !isEpic(i));

/** Every open issue's number → the stage the board should show; an epic has none, and its card shows none. */
export const stagesFor = (issues: readonly BoardIssue[]): Map<number, Stage | null> =>
  new Map(
    issues.filter((i) => i.state === 'OPEN').map((i) => [i.number, isEpic(i) ? null : stageOf(i)]),
  );

/** In no version, or left in one whose milestone is closed: no turn comes for it. */
const isUnscheduled = (i: BoardIssue): boolean => i.milestone === null || i.milestoneClosed;

/** The lowest version still to come that has open work. A milestone that is not a version is no turn's. */
const currentMilestone = (issues: readonly BoardIssue[]): string =>
  lowestVersion(
    open(issues)
      .filter((i) => !isUnscheduled(i))
      .map((i) => i.milestone),
  ) ?? '';

const head = (i: BoardIssue): string => `  #${String(i.number).padEnd(4)} ${i.title}`;
const labelsOf = (i: BoardIssue): string => i.labels.join(' ');
const weightAndLabels = (i: BoardIssue): string =>
  [i.priority ?? '', i.effort === null ? '' : `${i.effort} effort`, labelsOf(i)]
    .filter((part) => part !== '')
    .join(' · ');

const section = (title: string, rows: readonly string[]): string[] =>
  rows.length === 0 ? [] : ['', `${title} (${String(rows.length / 2)})`, ...rows];

export const render = (issues: readonly BoardIssue[], now: Date): string => {
  const all = open(issues).sort((a, b) => a.number - b.number);
  const overdue = all.filter((i) => isPastItsDay(i, now));
  const mine = all.filter((i) => !overdue.includes(i));
  const milestone = currentMilestone(issues);
  const stage = (s: Stage, keep: (i: BoardIssue) => boolean = () => true): BoardIssue[] =>
    mine.filter((i) => stageOf(i) === s && keep(i));

  const flaky = overdue
    .sort(byPriority)
    .flatMap((i) => [
      head(i),
      `        ${i.waitsOn.length === 0 ? weightAndLabels(i) : `waiting on ${i.waitsOn.join(', ')}`}`,
    ]);
  const inReview = stage('In review').flatMap((i) => [
    head(i),
    `        ${i.closingPullRequests.map((n) => `PR #${String(n)}`).join(' ')} · ${labelsOf(i)}`,
  ]);
  const inProgress = stage('In progress').flatMap((i) => {
    const idle = idleDays(i, now);
    const age = idle >= IDLE_FLAG_DAYS ? `${String(idle)}d idle` : `${String(idle)}d`;
    return [
      head(i),
      `        ${i.assignees.map((a) => `@${a}`).join(' ')} · ${labelsOf(i)} · ${age}`,
    ];
  });
  const ready = (title: string, keep: (i: BoardIssue) => boolean): string[] =>
    section(
      title,
      stage('Ready', keep)
        .sort(byPriority)
        .flatMap((i) => [head(i), `        ${weightAndLabels(i)}`]),
    );
  const blocked = (title: string, keep: (i: BoardIssue) => boolean): string[] =>
    section(
      title,
      stage('Backlog', keep).flatMap((i) => [
        head(i),
        `        waiting on ${i.waitsOn.join(', ')}`,
      ]),
    );

  const inCurrent = (i: BoardIssue): boolean => i.milestone === milestone;

  return [
    `\nMilestone ${milestone === '' ? '(none)' : milestone} — ${String(all.length)} open`,
    ...section('FLAKY TESTS PAST THEIR DAY, TAKE THESE FIRST', flaky),
    ...section('IN REVIEW', inReview),
    ...section('IN PROGRESS', inProgress),
    ...ready(`READY IN ${milestone}`, inCurrent),
    ...blocked(`BLOCKED IN ${milestone}`, inCurrent),
    ...ready('UNSCHEDULED READY', isUnscheduled),
    ...blocked('UNSCHEDULED BLOCKED', isUnscheduled),
    '',
  ].join('\n');
};
