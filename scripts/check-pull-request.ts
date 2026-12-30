/**
 * A pull request is one task, touching what its task is about (#126).
 *
 * Scope creep inside a task is how debt arrives unreviewed: asked to fix X, the
 * change also reworks Y, and the review that would have caught Y is now too
 * large to do properly. Each rule is a failing check rather than a convention.
 * Size is not one of them: a feature is as large as it is, and the line budget
 * that was here (D-74) was taken away at the owner's request:
 *
 * 1. **It names its task.** The body says `Closes #n` — or `Part of #n` for a
 *    task that takes several pull requests. No author is excused (D-219).
 * 2. **It touches what its task is about.** The issues it names carry area
 *    labels, and each area allows some paths; a file outside all of them fails.
 *    There is no label for this one: split the change, or name the issue it
 *    also serves.
 * 3. **It says how it fails.** A change to the product — `apps/` or
 *    `packages/` — answers each category of `CONTRIBUTING.md` §6.9 under
 *    `## Failure modes`, one line each: the test that covers it, or why it cannot
 *    apply. Documents, tests, tooling and configuration owe none. Whether an answer is good is the reviewer's; that none is missing
 *    is this check's (D-178).
 * 4. **Its commits are Conventional Commits**, every subject of them, and
 * 5. **a new runtime dependency says why**, under `## New runtime dependency?`
 *    (`CONTRIBUTING.md` §8, §1.12).
 *
 * Run in CI on every pull request; `bun run check:pr <number>` runs it locally.
 */
import { CROSS_CUTTING_LABELS } from './issue-labels';
import { OWN } from './repository';

/**
 * Never about a task's area, and allowed in every task: tests, documents, generated files, and the records that name
 * places in the code of every area (the mutations, the design exceptions, the size ceilings, the core's imports of the web's
 * modules), which change when that code moves or shrinks. What reads such a record and rules by it is counted.
 */
const UNMETERED = [
  /\.test\.tsx?$/,
  /^docs\//,
  /\.md$/,
  /(^|\/)bun\.lock$/,
  /^packages\/db\/src\/schema\.ts$/,
  /^packages\/tokens\/src\/generated\//,
  /^\.env\.example$/,
  /(^|\/)package\.json$/,
  /^scripts\/mutations\//,
  /^packages\/tokens\/exceptions\.json$/,
  /^scripts\/size-ceilings\.json$/,
  /^scripts\/core-imports-of-modules\.json$/,
];

/**
 * What each area label allows. A cross-cutting label on the issue lifts every
 * limit (`CROSS_CUTTING_LABELS`); any other label (`ui`, `chat`) sets none.
 */
const AREA_PATHS: Readonly<Record<string, readonly string[]>> = {
  web: ['apps/web/', 'packages/types/', 'packages/markdown/'],
  api: ['apps/api/', 'packages/types/', 'packages/db/', 'packages/markdown/'],
  realtime: ['apps/api/', 'packages/types/'],
  database: ['packages/db/', 'apps/api/'],
  contracts: ['packages/types/', 'apps/api/', 'apps/web/'],
  docs: [],
};

export interface ChangedFile {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface PullRequest {
  readonly body: string;
  readonly author: string;
  readonly labels: readonly string[];
  readonly files: readonly ChangedFile[];
  /** The first line of each commit's message. */
  readonly subjects: readonly string[];
  /** Names a manifest's `dependencies` have now and did not have where the branch left main. */
  readonly addedDependencies: readonly string[];
}

/** A word that closes an issue, or "part of", then the issue in any form GitHub links: a colon may stand between. */
const NAMED_ISSUE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of)(?:\s*:\s*|\s+)(?:https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)?#|GH-)(\d+)/gi;

/** `Closes #12`, `fixes: purlay/purlay#3`, `Part of #202` — every issue the text names, of any repository. */
export const namedIssues = (
  text: string,
): readonly { readonly repository: string; readonly number: number }[] =>
  [...text.matchAll(NAMED_ISSUE)].map(([, inAddress, before, number]) => ({
    repository: (inAddress ?? before ?? OWN).toLowerCase(),
    number: Number(number),
  }));

/** Those of this repository, each once. */
export const linkedIssues = (body: string): number[] => [
  ...new Set(
    namedIssues(body)
      .filter(({ repository }) => repository === OWN)
      .map(({ number }) => number),
  ),
];

const unmetered = (path: string): boolean => UNMETERED.some((pattern) => pattern.test(path));

/** `CONTRIBUTING.md` §6.9's categories, in its order, as the pull request template names them. */
export const FAILURE_MODES = [
  'Refused input',
  'Authority',
  'Concurrency',
  'Partial failure',
  'Network and time',
  'Volume',
] as const;

/** What a reader sees under `## <heading>`, up to the next one; empty when there is no such heading. */
const sectionOf = (body: string, heading: string): string => {
  // Until nothing changes: removing one comment can join the halves of another.
  let visible = body;
  for (let before = ''; before !== visible;) {
    before = visible;
    visible = visible.replace(/<!--[\s\S]*?-->/g, '');
  }
  const found = new RegExp(
    `^##\\s+${RegExp.escape(heading)}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`,
    'im',
  );
  return found.exec(visible)?.[1] ?? '';
};

/** `type(scope)!: what changed`, of the Conventional Commits types. */
const CONVENTIONAL_SUBJECT =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^()\s][^()]*\))?!?: \S/;

const dependenciesOf = (manifest: string): string[] =>
  Object.entries(
    (JSON.parse(manifest) as { dependencies?: Record<string, string> }).dependencies ?? {},
  )
    .filter(([, version]) => !version.startsWith('workspace:'))
    .map(([name]) => name);

/** What a `package.json` installs for the product now that it did not before; `before` is absent for a new file. */
export const addedRuntimeDependencies = (before: string | undefined, after: string): string[] => {
  const had = new Set(before === undefined ? [] : dependenciesOf(before));
  return dependenciesOf(after).filter((name) => !had.has(name));
};

/** A reason is a few words more than the names themselves. */
const WORDS_OF_A_REASON = 4;

/** Those the section does not name, or all of them when it gives names and no reason. */
const unexplained = (body: string, added: readonly string[]): readonly string[] => {
  let rest = sectionOf(body, 'New runtime dependency?');
  const unnamed = added.filter((name) => {
    const named = new RegExp(`(?<![\\w@/.-])${RegExp.escape(name)}(?![\\w/-]|\\.\\w)`, 'g');
    const found = named.test(rest);
    rest = rest.replace(named, ' ');
    return !found;
  });
  if (unnamed.length > 0) return unnamed;
  return (rest.match(/\p{L}{2,}/gu) ?? []).length < WORDS_OF_A_REASON ? added : [];
};

/**
 * The categories with no answer under `## Failure modes`. A comment is not an
 * answer, so the template left as it is answers nothing; a line under another
 * heading does not count either.
 */
export const unansweredFailureModes = (body: string): string[] => {
  const section = sectionOf(body, 'Failure modes');
  const answers = new Set(
    [
      ...section.matchAll(/^[ \t]*(?:[-*][ \t]+)?\**([^:*\n]+?)\**[ \t]*:\**[ \t]*([^\s*].*)$/gm),
    ].map((match) => (match[1] ?? '').trim().toLowerCase()),
  );
  return FAILURE_MODES.filter((mode) => !answers.has(mode.toLowerCase()));
};

/** The code a person uses: what §6.9's bad day happens to. Tooling and configuration owe none. */
const touchesTheProduct = (file: ChangedFile): boolean =>
  /^(apps|packages)\//.test(file.path) && !unmetered(file.path);

/** Every rule the pull request breaks, in words a person can act on; empty when it passes. */
export const judge = (
  pull: PullRequest,
  issueLabels: ReadonlyMap<number, readonly string[]>,
): string[] => {
  const problems: string[] = [];

  const issues = linkedIssues(pull.body);
  if (issues.length === 0) {
    problems.push(
      'It names no issue. Say "Closes #n", or "Part of #n" for a task that takes several pull requests.',
    );
  }

  const unanswered = pull.files.some(touchesTheProduct) ? unansweredFailureModes(pull.body) : [];
  if (unanswered.length > 0) {
    problems.push(
      `It does not say how it fails: nothing under "## Failure modes" for ${unanswered.join(', ')}. One line each — the test that covers it, or why it cannot apply (CONTRIBUTING.md §6.9).`,
    );
  }

  const unconventional = pull.subjects.filter((subject) => !CONVENTIONAL_SUBJECT.test(subject));
  if (unconventional.length > 0) {
    problems.push(
      `Not a Conventional Commit: ${unconventional.map((subject) => `"${subject}"`).join(', ')}. A subject is "type(scope): what changed" (CONTRIBUTING.md §8).`,
    );
  }

  const unsaid =
    pull.addedDependencies.length > 0 ? unexplained(pull.body, pull.addedDependencies) : [];
  if (unsaid.length > 0) {
    problems.push(
      `It does not say why it needs ${unsaid.join(', ')}: name each new runtime dependency and its reason under "## New runtime dependency?" (CONTRIBUTING.md §1.12).`,
    );
  }

  const labels = issues.flatMap((issue) => issueLabels.get(issue) ?? []);
  if (issues.length > 0 && !labels.some((label) => CROSS_CUTTING_LABELS.includes(label))) {
    const allowed = labels.flatMap((label) => AREA_PATHS[label] ?? []);
    const areas = labels.filter((label) => label in AREA_PATHS);
    if (areas.length > 0) {
      const outside = pull.files
        .map((file) => file.path)
        .filter((path) => !unmetered(path) && !allowed.some((prefix) => path.startsWith(prefix)));
      if (outside.length > 0) {
        problems.push(
          `It touches files outside what its issues are about (${areas.join(', ')}): ${outside.join(', ')}. Split it, or name the issue those files serve.`,
        );
      }
    }
  }
  return problems;
};
