/**
 * What an issue nobody planned is given (D-474), as pure rules: a guess that says it is one.
 *
 * A default fills an empty field, once. The issue's one comment (`issues-check-run.ts`) remembers what was given, so a
 * value somebody cleared is asked for and not guessed again. A type is never guessed: it decides which rules apply.
 */
import {
  isEpic,
  misplannedIn,
  versionAfter,
  versionUnderWay,
  type BoardIssue,
} from './board-rules';

const FIELDS = { priority: 'Priority', effort: 'Effort', milestone: 'Version' } as const;
type Field = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as Field[];

export type Defaults = Readonly<Partial<Record<Field, string>>>;

const DAY_MS = 86_400_000;

export interface Plan {
  /** Every open issue, by its number. */
  readonly all: ReadonlyMap<number, BoardIssue>;
  /** The titles of the open milestones. */
  readonly versions: readonly string[];
  /** What this issue was given before. */
  readonly given: Defaults;
  readonly now: Date;
}

export const withDefaults = (issue: BoardIssue, defaults: Defaults): BoardIssue => ({
  ...issue,
  ...defaults,
});

/** Those of the defaults that still meet an empty field. */
export const stillEmpty = (issue: BoardIssue, defaults: Defaults): Defaults =>
  Object.fromEntries(
    NAMES.filter((name) => issue[name] === null && defaults[name] !== undefined).map((name) => [
      name,
      defaults[name],
    ]),
  );

export const defaultsFor = (issue: BoardIssue, { all, versions, given, now }: Plan): Defaults => {
  // Whoever opened it may be filling it in this minute.
  if (now.getTime() - Date.parse(issue.createdAt) < DAY_MS) return {};
  const current = versionUnderWay(versions);
  const next = current === undefined ? undefined : versionAfter(current, versions);
  const guesses: Defaults = {
    priority: 'Medium',
    effort: isEpic(issue) ? 'High' : 'Medium',
    // The version under way is full already, and one that contradicts another issue's is no safe guess.
    ...(next === undefined || misplannedIn({ ...issue, milestone: next }, all).length > 0
      ? {}
      : { milestone: next }),
  };
  return stillEmpty(
    issue,
    Object.fromEntries(Object.entries(guesses).filter(([name]) => !(name in given))),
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

/** What an earlier note remembers. */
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
