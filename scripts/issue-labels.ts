/**
 * The labels an issue may carry, in one place: the board's rules, the pull request check, the claim and
 * `issues:check` all read them here. A label is one word and says what an issue is about. What kind of
 * issue it is, how urgent and for which version are fields of their own (D-474).
 */

/** The parts of the code. Two issues under way in one of them can meet in the same files. */
export const AREA_LABELS: readonly string[] = ['api', 'web', 'database', 'realtime', 'contracts'];

/** Work that may touch any file, so a pull request for it is held to no area. */
export const CROSS_CUTTING_LABELS: readonly string[] = ['infra', 'ci', 'testing', 'security'];

export const ISSUE_LABELS: readonly string[] = [
  ...AREA_LABELS,
  ...CROSS_CUTTING_LABELS,
  'ui',
  'ux',
  'performance',
  'accessibility',
  'docs',
  'dependencies',
  'chat',
  'projects',
  'ideas',
  'desktop',
  'mobile',
];

/** Moves many files, so nothing else may be under way in its area. An instruction to `claim`, not a subject. */
export const EXCLUSIVE_LABEL = 'exclusive';
