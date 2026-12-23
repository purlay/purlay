/**
 * What an issue nobody planned is given (D-474), as pure rules: a guess that says it is one.
 *
 * A default fills a field that never had a value. GitHub's own history of the issue says whether it had one, so a value
 * somebody cleared is asked for and not guessed, also when the note that called it a default is gone. A type is never
 * guessed: it decides which rules apply.
 */
import {
  isEpic,
  misplannedIn,
  versionAfter,
  versionUnderWay,
  type BoardIssue,
} from './board-rules';

const FIELDS = { priority: 'Priority', effort: 'Effort', milestone: 'Version' } as const;
export type Field = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as Field[];

export type Defaults = Readonly<Partial<Record<Field, string>>>;

const DAY_MS = 86_400_000;

export interface Plan {
  /** Every open issue, by its number. */
  readonly all: ReadonlyMap<number, BoardIssue>;
  /** The titles of the open milestones. */
  readonly versions: readonly string[];
  /** The tags of the versions that are out. The milestone of one can still be open. */
  readonly released: readonly string[];
  /** The fields that have or had a value, whoever gave it. */
  readonly everSet: readonly Field[];
  readonly now: Date;
}

export const withDefaults = (issue: BoardIssue, defaults: Defaults): BoardIssue => ({
  ...issue,
  ...defaults,
});

/** Whether every plan that could be kept still can with this issue in that version: its own, and those of what waits on it or is a part of it. */
const fits = (issue: BoardIssue, milestone: string, all: Plan['all']): boolean => {
  const before = new Map(all).set(issue.number, issue);
  const after = new Map(all).set(issue.number, { ...issue, milestone });
  return [...before].every(
    ([number, each]) =>
      misplannedIn(after.get(number) ?? each, after).length <= misplannedIn(each, before).length,
  );
};

export const defaultsFor = (
  issue: BoardIssue,
  { all, versions, released, everSet, now }: Plan,
): Defaults => {
  // Whoever opened it may be filling it in this minute.
  if (now.getTime() - Date.parse(issue.createdAt) < DAY_MS) return {};
  const toCome = versions.filter((version) => !released.includes(version));
  const current = versionUnderWay(toCome);
  // The version under way is full already.
  const next = current === undefined ? undefined : versionAfter(current, toCome);
  const guesses: Defaults = {
    priority: 'Medium',
    effort: isEpic(issue) ? 'High' : 'Medium',
    ...(next === undefined || !fits(issue, next, all) ? {} : { milestone: next }),
  };
  return Object.fromEntries(
    NAMES.filter(
      (name) => issue[name] === null && guesses[name] !== undefined && !everSet.includes(name),
    ).map((name) => [name, guesses[name]]),
  );
};

/** What the note says of the defaults, and in its last line remembers of them. */
export const givenLines = (issue: BoardIssue, given: Defaults): string[] => {
  const names = NAMES.filter((name) => given[name] !== undefined);
  if (names.length === 0) return [];
  const standing = names.filter((name) => issue[name] === given[name]);
  return [
    ...(standing.length === 0
      ? []
      : [
          '',
          'Nobody had chosen these, so they were set to a default:',
          '',
          ...standing.map((name) => `- ${FIELDS[name]}: ${given[name] ?? ''} (a default)`),
          '',
          'Change what does not fit: a default is given once, and never over a choice.',
        ]),
    '',
    `<!-- given: ${names.map((name) => `${name}=${given[name] ?? ''}`).join(' ')} -->`,
  ];
};

/** What an earlier note remembers: which of the values are called a default. */
export const givenIn = (note: string): Defaults => {
  const pairs = /<!-- given: (.+) -->/.exec(note)?.[1]?.split(' ') ?? [];
  return Object.fromEntries(
    pairs
      .map((pair) => pair.split('='))
      .filter(([name, value]) => name !== undefined && name in FIELDS && value !== undefined),
  ) as Defaults;
};

/** `Priority Medium, Version v0.21.0`, for the run's page. */
export const inWords = (defaults: Defaults): string =>
  NAMES.filter((name) => defaults[name] !== undefined)
    .map((name) => `${FIELDS[name]} ${defaults[name] ?? ''}`)
    .join(', ');
