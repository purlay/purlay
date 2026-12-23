/**
 * What the project board shows, what every issue has to have and what a claim may do, as pure rules.
 *
 * Status is derived rather than kept by hand (CONTRIBUTING §7): an issue is in
 * review when an open pull request closes it, in progress when somebody holds
 * it, backlog while something it waits on is open, ready otherwise. Nothing here
 * reads GitHub or the clock; `board-github.ts` fetches, callers pass `now`.
 */
import { AREA_LABELS, ISSUE_LABELS } from './issue-labels';

export type Stage = 'Backlog' | 'Ready' | 'In progress' | 'In review';

export interface BoardIssue {
  readonly number: number;
  readonly title: string;
  readonly state: 'OPEN' | 'CLOSED';
  /** The issue's type, one of `ISSUE_TYPES` unless the organization adds one. */
  readonly type: string | null;
  /** The organization's Priority field. */
  readonly priority: string | null;
  /** The organization's Effort field: how big the work is (CONTRIBUTING §7). */
  readonly effort: string | null;
  readonly milestone: string | null;
  /** A closed milestone is a version that is out, or was given up: nothing is done in it any more. */
  readonly milestoneClosed: boolean;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  /** The open issues this one is "blocked by" on GitHub: `#5`, or `owner/name#5` for another repository's. */
  readonly waitsOn: readonly string[];
  /** The number of the issue this one is a part of, if that is this repository's. */
  readonly parent: number | null;
  /** Numbers of the open pull requests whose body closes this issue. */
  readonly closingPullRequests: readonly number[];
  readonly createdAt: string;
  /** When it was last opened: later than `createdAt` for one that was closed and opened again. */
  readonly openedAt: string;
  readonly updatedAt: string;
}

export type Refusal = { readonly reason: string } | null;

export const ISSUE_TYPES: readonly string[] = ['Epic', 'Feature', 'Task', 'Bug'];

/** The organization's Priority values, the most urgent first. */
const PRIORITIES: readonly string[] = ['Urgent', 'High', 'Medium', 'Low'];

/** The organization's Effort values, the smallest first. */
const EFFORTS: readonly string[] = ['Low', 'Medium', 'High'];

const MOST_LABELS = 3;
const ONE_AT_A_TIME_LABEL = 'database';
const DAY_MS = 86_400_000;

export const isEpic = (issue: BoardIssue): boolean => issue.type === 'Epic';

/** No value, or one the list does not know, comes after every known one. */
const placeIn = (values: readonly string[], value: string | null): number => {
  const at = values.indexOf(value ?? '');
  return at === -1 ? values.length : at;
};

/** The most urgent first, of those the smallest; the older issue first among equals. */
export const byPriority = (a: BoardIssue, b: BoardIssue): number =>
  placeIn(PRIORITIES, a.priority) - placeIn(PRIORITIES, b.priority) ||
  placeIn(EFFORTS, a.effort) - placeIn(EFFORTS, b.effort) ||
  a.number - b.number;

/** `a, b or c`, for a sentence that names the choices. */
const eitherOf = (values: readonly string[]): string =>
  `${values.slice(0, -1).join(', ')} or ${values.slice(-1).join('')}`;

/** What of its priority and its effort the issue still needs. A value the list does not know is as good as none. */
const unweighed = (issue: BoardIssue): string[] => [
  ...(PRIORITIES.includes(issue.priority ?? '') ? [] : [`a priority (${eitherOf(PRIORITIES)})`]),
  ...(EFFORTS.includes(issue.effort ?? '') ? [] : [`an effort (${eitherOf(EFFORTS)})`]),
];

/** Every issue is planned for a version (D-32), and its milestone is written as that release's tag is. */
const isVersion = (milestone: string | null): milestone is string =>
  milestone !== null && /^v\d+\.\d+\.\d+$/.test(milestone);

/** Below zero when `a` comes out before `b`: by number, so v0.9.0 is before v0.10.0. */
const byVersion = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** The lowest version among the milestones, whatever else they hold. */
export const lowestVersion = (milestones: readonly (string | null)[]): string | undefined =>
  milestones.filter(isVersion).sort(byVersion).at(0);

/** The versions a script may put work in. A patch holds what a person chose for it and nothing else (D-474). */
const forAnyWork = (milestones: readonly string[]): string[] =>
  milestones.filter((milestone) => isVersion(milestone) && milestone.endsWith('.0'));

/** The version under way among the milestones, for work a script opens. */
export const versionUnderWay = (milestones: readonly string[]): string | undefined =>
  lowestVersion(forAnyWork(milestones));

/** The version after this one among the milestones, for work this one left. */
export const versionAfter = (version: string, milestones: readonly string[]): string | undefined =>
  versionUnderWay(milestones.filter((other) => byVersion(other, version) > 0));

/** What the issue still needs to be planned for a version. */
const unplanned = ({ milestone, milestoneClosed }: BoardIssue): string[] => {
  if (!isVersion(milestone)) return ['a milestone that is a version (`v1.2.3`)'];
  return milestoneClosed ? [`a version still to come (${milestone} is closed)`] : [];
};

const WEIGHTS = new Set([...PRIORITIES, ...EFFORTS].map((value) => value.toLowerCase()));

/** A label that says how urgent or how big the issue is: a second place for what a field says (D-474). */
const isWeight = (label: string): boolean =>
  /priority|effort/i.test(label) || WEIGHTS.has(label.toLowerCase());

const quoted = (labels: readonly string[]): string =>
  labels.map((label) => `\`${label}\``).join(', ');

/** What an open issue still lacks of the facts every issue has (D-474), each as a phrase after "needs". */
export const missingFrom = (issue: BoardIssue): string[] => {
  const known = issue.labels.filter((label) => ISSUE_LABELS.includes(label));
  const others = issue.labels.filter((label) => !ISSUE_LABELS.includes(label));
  const weights = others.filter(isWeight);
  const unknown = others.filter((label) => !isWeight(label));
  return [
    ...(ISSUE_TYPES.includes(issue.type ?? '') ? [] : [`a type (${eitherOf(ISSUE_TYPES)})`]),
    ...unweighed(issue),
    ...unplanned(issue),
    ...(known.length === 0 ? ['a label (one to three)'] : []),
    ...(known.length > MOST_LABELS
      ? [`at most three labels (it has ${String(known.length)})`]
      : []),
    ...(weights.length === 0
      ? []
      : [`no label for its priority or its effort, which are fields (${quoted(weights)})`]),
    ...(unknown.length === 0 ? [] : [`no label outside the set (${quoted(unknown)})`]),
  ];
};

type World = ReadonlyMap<number, BoardIssue>;

/**
 * Where the issue's version cannot be kept beside another's, each as a phrase after "needs" (D-474): what it waits on
 * is planned for a later one, or the whole it is a part of for an earlier one. `all` holds the open issues.
 */
export const misplannedIn = (issue: BoardIssue, all: World): string[] => {
  const { milestone } = issue;
  if (!isVersion(milestone)) return [];
  const versionOf = (number: number): string | undefined => {
    const planned = all.get(number)?.milestone ?? null;
    return isVersion(planned) ? planned : undefined;
  };
  const blockers = issue.waitsOn.flatMap((blocker) => {
    // Another repository's versions are its own.
    const number = /^#(\d+)$/.exec(blocker)?.[1];
    const planned = number === undefined ? undefined : versionOf(Number(number));
    return planned !== undefined && byVersion(planned, milestone) > 0
      ? [
          `a version that is not before ${planned}, which ${blocker} is planned for: it waits on that`,
        ]
      : [];
  });
  const whole = issue.parent === null ? undefined : versionOf(issue.parent);
  return whole !== undefined && byVersion(whole, milestone) < 0
    ? [
        ...blockers,
        `a version that is not after ${whole}, which its parent #${String(issue.parent)} is planned for`,
      ]
    : blockers;
};

export const stageOf = (issue: BoardIssue): Stage => {
  if (issue.closingPullRequests.length > 0) return 'In review';
  if (issue.assignees.length > 0) return 'In progress';
  if (issue.waitsOn.length > 0) return 'Backlog';
  return 'Ready';
};

const areasOf = (issue: BoardIssue): string[] =>
  issue.labels.filter((label) => AREA_LABELS.includes(label));

const hasLabel = (issue: BoardIssue, label: string): boolean => issue.labels.includes(label);

const underWay = (issue: BoardIssue): boolean =>
  issue.state === 'OPEN' && ['In progress', 'In review'].includes(stageOf(issue));

const sharesArea = (a: BoardIssue, b: BoardIssue): boolean =>
  areasOf(a).some((area) => areasOf(b).includes(area));

/** Issues already under way that touch the same part of the code as this one. */
export const sameAreaInProgress = (issue: BoardIssue, all: World): BoardIssue[] =>
  [...all.values()].filter(
    (other) => other.number !== issue.number && underWay(other) && sharesArea(issue, other),
  );

const refusal = (reason: string): Refusal => ({ reason });

/** Why `me` may not start this issue now, or null. The first reason that applies. */
export const claimRefusal = (issue: BoardIssue, all: World, me: string): Refusal => {
  if (issue.state === 'CLOSED') return refusal(`#${String(issue.number)} is closed`);
  if (isEpic(issue))
    return refusal(`#${String(issue.number)} is an epic; claim one of its children`);
  const others = issue.assignees.filter((login) => login !== me);
  if (others.length > 0) {
    return refusal(
      `#${String(issue.number)} is already held by ${others.map((o) => `@${o}`).join(', ')}`,
    );
  }
  if (issue.assignees.includes(me)) return null;
  const [pullRequest] = issue.closingPullRequests;
  if (pullRequest !== undefined) {
    return refusal(`#${String(issue.number)} already has pull request #${String(pullRequest)}`);
  }

  if (issue.waitsOn.length > 0) {
    return refusal(`#${String(issue.number)} waits on ${issue.waitsOn.join(', ')}`);
  }

  const lacks = unweighed(issue);
  if (lacks.length > 0) {
    return refusal(
      `#${String(issue.number)} still needs ${lacks.join(' and ')}, set in the right-hand column of the issue's page`,
    );
  }

  if (hasLabel(issue, ONE_AT_A_TIME_LABEL)) {
    const running = sameAreaInProgress(issue, all).find((other) =>
      hasLabel(other, ONE_AT_A_TIME_LABEL),
    );
    if (running) {
      return refusal(
        `#${String(running.number)} is already changing the database; migrations are numbered, so one at a time`,
      );
    }
  }
  return null;
};

export const idleDays = (issue: BoardIssue, now: Date): number =>
  Math.floor((now.getTime() - new Date(issue.updatedAt).getTime()) / DAY_MS);
