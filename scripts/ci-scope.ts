/**
 * What a run has to prove, said once before the heavy jobs start (D-332): whether the change is *light*, and whether
 * the commit on main is one whose content was *already verified*. The two let the pipeline stop spending twenty-six
 * minutes on what a smaller proof already covers, and neither lowers what a change must pass:
 *
 * - **light** (pull requests, and the merge queue's commit against the commit it is built on, when that is content main
 *   had proved, D-410): every changed file is a document, or `package.json` with its version line the only
 *   line that moved. No source, test, script, workflow or dependency changed, so no test of the code can have a
 *   different answer. What can read a document is a test that needs no database, so `light-suite` runs every one of
 *   those, in place of `schema`'s coverage run of all of them. Anything else — a single other file, a `package.json`
 *   change that is not the version, a patch GitHub did not send — is not light, and gets everything.
 * - **reuse** (pushes to main): the commit's tree is the tree of a pull request's head whose own `verify` succeeded
 *   with the heavy jobs *run*, not skipped — the same content, proven by the same jobs. Or the commit is a light
 *   change on top of a base that is itself reused (a release: version and notes on a tested tree), to depth
 *   `DEPTH`. A rebase that changed the tree (main moved) matches nothing and gets the full run, as before. Or —
 *   first, and the usual case with the merge queue — the commit is the very one a `merge_group` run passed: the queue
 *   moves main to the commit it tested (D-399). A pull request run in which a heavy job only reused a proof is no
 *   proof for main, since a pull request's own proofs are its code's to write; the queue's run may have reused one,
 *   since the queue believes only main's and its own (`scripts/ci-proof.ts`).
 *
 *   bun run ci:scope        in CI: writes `light=…` and `reuse=…` to its output
 */
import { appendFileSync } from 'node:fs';
import { run, type Run } from './ci-changes';
import { REUSED_STEP } from './ci-proof';

/** Documents a test can read, and that no code reads as input to anything but a test: `docs/` and the root `*.md`. */
const DOCUMENT = /^(docs\/|[^/]+\.md$)/;

/** A path that climbs out of where it starts is not what it names: GitHub never sends one, and none is believed. */
const climbs = (name: string): boolean =>
  name.split('/').some((part) => part === '..' || part === '.');

/** The jobs that must have *run* — not been skipped for a path — for a pull request to be proof of its tree. */
export const HEAVY = ['static', 'schema', 'browser', 'module-suites'] as const;

/** How far a light change may be traced back to a verified base: a release on a tested tree is one. */
export const DEPTH = 3;

export interface ChangedFile {
  readonly filename: string;
  readonly previous_filename?: string | undefined;
  readonly patch?: string | undefined;
}

/**
 * Whether a patch of `package.json` moves the version line and nothing else: one removed and one added line, both
 * `"version": "x.y.z"`, and no other `+` or `-` line.
 */
export const movesOnlyTheVersion = (patch: string | undefined): boolean => {
  if (patch === undefined) return false;
  const changed = patch
    .split('\n')
    .filter((line) => /^[+-]/.test(line) && !line.startsWith('+++') && !line.startsWith('---'));
  const version = /^[+-]\s*"version":\s*"\d+\.\d+\.\d+"\s*,?\s*$/;
  return (
    changed.length === 2 &&
    changed.every((line) => version.test(line)) &&
    changed.some((line) => line.startsWith('-')) &&
    changed.some((line) => line.startsWith('+'))
  );
};

export const isLight = (files: readonly ChangedFile[]): boolean =>
  files.length > 0 &&
  files.every((file) => {
    const named = [file.filename, file.previous_filename].filter(
      (name): name is string => name !== undefined,
    );
    if (named.every((name) => DOCUMENT.test(name) && !climbs(name))) return true;
    return (
      named.length === 1 && file.filename === 'package.json' && movesOnlyTheVersion(file.patch)
    );
  });

const ask = (spawn: Run, args: readonly string[]): string => {
  const done = spawn(['gh', 'api', ...args]);
  if (done.exitCode !== 0) throw new Error(`gh api ${args.join(' ')} failed: ${done.stderr}`);
  return done.stdout.trim();
};

/** A file as `gh` writes it: a field GitHub left out is `null`, where `ChangedFile` leaves it out. */
interface RawChangedFile {
  readonly filename: string;
  readonly previous_filename: string | null;
  readonly patch: string | null;
}

const changedFileOf = (raw: RawChangedFile): ChangedFile => ({
  filename: raw.filename,
  previous_filename: raw.previous_filename ?? undefined,
  patch: raw.patch ?? undefined,
});

/** The files of a pull request, with their patches. */
export const filesWithPatches = (
  repository: string,
  number: string,
  spawn: Run = run,
): ChangedFile[] => {
  const listed = ask(spawn, [
    `repos/${repository}/pulls/${number}/files`,
    '--paginate',
    '--jq',
    '.[] | {filename, previous_filename, patch} | tojson',
  ]);
  return listed
    .split('\n')
    .filter(Boolean)
    .map((line) => changedFileOf(JSON.parse(line) as RawChangedFile));
};

/** GitHub sends at most this many files of a comparison: a change that fills it may be hiding what is past it. */
const COMPARE_FILES_MAX = 300;

/** The files that differ between two commits, with their patches; a comparison that may be cut short is an error. */
export const filesBetween = (
  repository: string,
  base: string,
  head: string,
  spawn: Run = run,
): ChangedFile[] => {
  const listed = ask(spawn, [
    `repos/${repository}/compare/${base}...${head}`,
    '--paginate',
    '--jq',
    '.files[] | {filename, previous_filename, patch} | tojson',
  ]);
  const files = listed
    .split('\n')
    .filter(Boolean)
    .map((line) => changedFileOf(JSON.parse(line) as RawChangedFile));
  if (files.length >= COMPARE_FILES_MAX) throw new Error('the comparison may be cut short');
  return files;
};

interface Evidence {
  /** `full` when every heavy job ran and succeeded; `light` when the light suite did. */
  readonly kind: 'full' | 'light';
  readonly base: string;
}

/** How long GitHub is given to say which pull request a commit just merged from, and how often it is asked. */
export const ASSOCIATION_WAITS = [5, 10, 15] as const;

/**
 * The merged pull requests a commit on main belongs to, as `number head base`. GitHub links a commit to its pull
 * request a few seconds after the merge, so an empty answer is asked again, a few times: giving up at once would
 * only cost the full run, but waiting a little usually saves it.
 */
const pullsOf = (
  repository: string,
  commit: string,
  spawn: Run,
  sleep: (seconds: number) => void,
): string[][] => {
  for (let attempt = 0; ; attempt += 1) {
    const found = ask(spawn, [
      `repos/${repository}/commits/${commit}/pulls`,
      '--jq',
      '.[] | select(.merged_at != null) | "\\(.number) \\(.head.sha) \\(.base.sha)"',
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' '));
    const wait = ASSOCIATION_WAITS[attempt];
    if (found.length > 0 || wait === undefined) return found;
    sleep(wait);
  }
};

const treeOfCommit = (repository: string, commit: string, spawn: Run): string =>
  ask(spawn, [`repos/${repository}/git/commits/${commit}`, '--jq', '.tree.sha']);

/** A job of a run as GitHub reports it: how it ended, and whether it only reused a proof (`REUSED_STEP` succeeded). */
interface Job {
  readonly conclusion: string;
  readonly reused: boolean;
}

/**
 * Whether a job *succeeded*: a plain job by its name, a matrix by every one of its legs, which GitHub names
 * `browser (chromium-dark, suite, 1)`. A name with no job, and a matrix with one leg that did not succeed, did not.
 */
const ran = (jobs: ReadonlyMap<string, Job>, name: string): boolean => {
  const legs = [...jobs].filter(([job]) => job === name || job.startsWith(`${name} (`));
  return legs.length > 0 && legs.every(([, job]) => job.conclusion === 'success');
};

/** The newest finished `ci` run of `event` on `head`, or '' when there is none. */
const newestRun = (repository: string, head: string, event: string, spawn: Run): string =>
  ask(spawn, [
    `repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=${event}&per_page=20`,
    '--jq',
    '[.workflow_runs[] | select(.status == "completed")] | sort_by(.created_at) | last | .id // empty',
  ]);

/** The jobs of a run, by name. */
const jobsOf = (repository: string, id: string, spawn: Run): Map<string, Job> => {
  const marker = JSON.stringify(REUSED_STEP);
  return new Map(
    ask(spawn, [
      `repos/${repository}/actions/runs/${id}/jobs`,
      '--paginate',
      '--jq',
      `.jobs[] | "\\(.name)\\t\\(.conclusion)\\t\\([.steps[]? | select(.name == ${marker} and .conclusion == "success")] | length > 0)"`,
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name = '', conclusion = '', reused = 'false'] = line.split('\t');
        return [name, { conclusion, reused: reused === 'true' }] as const;
      }),
  );
};

/**
 * Whether the merge queue's own run of exactly `commit` passed with every heavy job: the queue moves main to the commit
 * it tested, so a push of that commit is content the queue already proved. Its legs may have reused proofs: the queue
 * believes only main's and its own. An unreadable answer is "no".
 */
const queueProved = (repository: string, commit: string, spawn: Run): boolean => {
  try {
    const id = newestRun(repository, commit, 'merge_group', spawn);
    if (id === '') return false;
    const jobs = jobsOf(repository, id, spawn);
    return jobs.get('verify')?.conclusion === 'success' && HEAVY.every((heavy) => ran(jobs, heavy));
  } catch {
    return false;
  }
};

/** What a pull request's own newest finished `ci` run proved about its head, or null when it proved nothing. */
const evidenceOf = (
  repository: string,
  head: string,
  base: string,
  spawn: Run,
): Evidence | null => {
  const id = newestRun(repository, head, 'pull_request', spawn);
  if (id === '') return null;
  const jobs = jobsOf(repository, id, spawn);
  if (jobs.get('verify')?.conclusion !== 'success') return null;
  // A pull request's run may have believed its own earlier runs, whose proofs its own code could have written: a job
  // it did not run itself is no proof for main.
  if ([...jobs.values()].some((job) => job.reused)) return null;
  if (HEAVY.every((name) => ran(jobs, name))) return { kind: 'full', base };
  if (
    jobs.get('light-suite')?.conclusion === 'success' &&
    jobs.get('schema')?.conclusion === 'skipped'
  ) {
    return { kind: 'light', base };
  }
  return null;
};

/** Whether `commit` was pushed to main and its own `ci` run succeeded: what is on it was run, in full or by a proof. */
const provedOnMain = (repository: string, commit: string, spawn: Run): boolean => {
  try {
    return (
      ask(spawn, [
        `repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${commit}&event=push&per_page=20`,
        '--jq',
        '[.workflow_runs[] | select(.status == "completed" and .conclusion == "success")] | length',
      ]) !== '0'
    );
  } catch {
    return false;
  }
};

/**
 * Whether the merge queue's run of `commit` was a *light* one that passed, on a base main had already proved (D-410): the
 * light suite succeeded and the coverage run was skipped, which a queue run is only when `scope` called it light. What the
 * commit adds to its parent is documents or a version line, so the parent's proof is the commit's.
 */
const queueLightProved = (
  repository: string,
  commit: string,
  spawn: Run,
  depth: number,
  sleep: (seconds: number) => void,
): boolean => {
  try {
    const id = newestRun(repository, commit, 'merge_group', spawn);
    if (id === '') return false;
    const jobs = jobsOf(repository, id, spawn);
    if (
      jobs.get('verify')?.conclusion !== 'success' ||
      jobs.get('light-suite')?.conclusion !== 'success' ||
      jobs.get('schema')?.conclusion !== 'skipped'
    )
      return false;
    const parent = ask(spawn, [
      `repos/${repository}/git/commits/${commit}`,
      '--jq',
      '.parents[0].sha',
    ]);
    return parent !== '' && baseProved(repository, parent, spawn, depth - 1, sleep);
  } catch {
    return false;
  }
};

/**
 * Whether the content of `commit` on main was verified before it got there. Never throws a verdict on a read it
 * could not make: an unreadable answer is "no", which is the full run.
 */
export const reuses = (
  repository: string,
  commit: string,
  spawn: Run = run,
  depth: number = DEPTH,
  sleep: (seconds: number) => void = (seconds) => {
    Bun.sleepSync(seconds * 1000);
  },
): boolean => {
  if (depth <= 0) return false;
  if (queueProved(repository, commit, spawn)) return true;
  if (queueLightProved(repository, commit, spawn, depth, sleep)) return true;
  try {
    const tree = treeOfCommit(repository, commit, spawn);
    for (const [, head, base] of pullsOf(repository, commit, spawn, sleep)) {
      if (head === undefined || base === undefined) continue;
      if (treeOfCommit(repository, head, spawn) !== tree) continue;
      const evidence = evidenceOf(repository, head, base, spawn);
      if (evidence === null) continue;
      if (evidence.kind === 'full') return true;
      if (reuses(repository, evidence.base, spawn, depth - 1, sleep)) return true;
    }
  } catch {
    return false;
  }
  return false;
};

/** Whether a base is content main had proved: its own push run succeeded, or it is itself reused. */
const baseProved = (
  repository: string,
  base: string,
  spawn: Run,
  depth: number,
  sleep: (seconds: number) => void,
): boolean =>
  provedOnMain(repository, base, spawn) || reuses(repository, base, spawn, depth, sleep);

/**
 * Whether the merge queue's commit is light: what it adds to the commit it is built on is documents or a version line, and
 * that commit is content main had proved (D-410). A queue behind another group builds on a commit not on main yet and is not
 * light; an unreadable answer is "no".
 */
const queueIsLight = (repository: string, base: string, commit: string, spawn: Run): boolean => {
  if (base === '' || commit === '') return false;
  try {
    return (
      // The base is on main for a while or it is not: waiting for GitHub to link it to its pull request would only delay a no.
      baseProved(repository, base, spawn, DEPTH, () => undefined) &&
      isLight(filesBetween(repository, base, commit, spawn))
    );
  } catch {
    return false;
  }
};

/** The lines CI reads: written to `GITHUB_OUTPUT` when there is one, and returned. */
export const main = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
): string => {
  const event = environment['EVENT'] ?? '';
  const repository = environment['REPOSITORY'] ?? '';
  let light = false;
  let reuse = false;
  if (event === 'pull_request') {
    light = isLight(filesWithPatches(repository, environment['NUMBER'] ?? '', spawn));
  } else if (event === 'merge_group') {
    light = queueIsLight(
      repository,
      environment['BASE_SHA'] ?? '',
      environment['COMMIT'] ?? '',
      spawn,
    );
  } else if (event === 'push' && environment['BRANCH'] === 'main') {
    reuse = reuses(repository, environment['COMMIT'] ?? '', spawn);
  }
  const lines = [`light=${String(light)}`, `reuse=${String(reuse)}`].join('\n');
  const output = environment['GITHUB_OUTPUT'];
  if (output !== undefined) appendFileSync(output, `${lines}\n`);
  return lines;
};

if (import.meta.main) console.log(main(process.env));
