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
 * - **reuse** and **measured** (the merge queue): the entry's tree is its pull request's own, and that pull request's one
 *   run proved it (`pullRequestProof`, D-469). `measured` leaves the measurements out too.
 * - **measured**, **settled**, **promote** and **legs** (pushes to main): the queue's run of this very commit measured it, so
 *   it is not measured again and the queue's numbers become main's baselines (`queueMeasurements`, D-472).
 *
 *   bun run ci:scope        in CI: writes `light=…`, `reuse=…`, `measured=…` and, for main, the rest to its output
 */
import { appendFileSync } from 'node:fs';
import { run, type Run } from './ci-changes';
import { isoWeek, REUSED_STEP } from './ci-proof';

/** Documents a test can read, and that no code reads as input to anything but a test: `docs/` and the root `*.md`. */
const DOCUMENT = /^(docs\/|[^/]+\.md$)/;

/** A path that climbs out of where it starts is not what it names: GitHub never sends one, and none is believed. */
const climbs = (name: string): boolean =>
  name.split('/').some((part) => part === '..' || part === '.');

/** The jobs that must have *run* — not been skipped for a path — for a pull request to be proof of its tree. */
export const HEAVY = ['static', 'schema', 'browser', 'module-suites'] as const;

/** The step of a browser measuring leg that takes its numbers: one it skipped had its base's very inputs (D-399). */
export const MEASURING_STEP = 'the browser measurements, alone';

/** The step before it, which asks whether the leg has anything to measure: `MEASURING_STEP` is skipped only by its answer. */
export const UNCHANGED_STEP = 'whether this change can move what is measured';

/**
 * The step a measuring leg runs when it measured only what waits for the server (D-505): no number of the client was taken, so
 * main's push measures for itself, or the next change to the client would be held to a main nobody measured.
 */
export const SERVER_ONLY_STEP = 'only what waits for the server is measured';

/**
 * The step a measuring leg of a pull request runs when its time was up before it could judge a number (D-564): it passed with
 * that said, so its run is no proof for the queue, which measures again and has to judge.
 */
export const UNJUDGED_STEP = 'what this runner had no time to judge, the merge queue has to';

/** The artifact a measuring leg keeps its numbers in when they held, and only then (`ci.yml`). */
export const measurementsOf = (leg: MeasuringLeg): string =>
  `browser-measurements-${leg.project}-${String(leg.shard)}`;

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

/**
 * A job of a run as GitHub reports it: how it ended, whether it only reused a proof (`REUSED_STEP` succeeded), how its
 * `MEASURING_STEP` ended ('' when GitHub lists no such step), whether it asked if it had anything to measure
 * (`UNCHANGED_STEP` succeeded), whether it measured only what waits for the server (`SERVER_ONLY_STEP` succeeded), and whether
 * it left a number unjudged (`UNJUDGED_STEP` succeeded).
 */
interface Job {
  readonly conclusion: string;
  readonly reused: boolean;
  readonly measuring: string;
  readonly asked: boolean;
  readonly serverOnly: boolean;
  readonly unjudged: boolean;
}

/**
 * Whether a job *succeeded*: a plain job by its name, a matrix by every one of its legs, which GitHub names
 * `browser (chromium-dark, suite, 1)`. A name with no job, and a matrix with one leg that did not succeed, did not.
 */
const ran = (jobs: ReadonlyMap<string, Job>, name: string): boolean => {
  const legs = [...jobs].filter(([job]) => job === name || job.startsWith(`${name} (`));
  return legs.length > 0 && legs.every(([, job]) => job.conclusion === 'success');
};

/** Whether a run was a light one that passed its suite: only then does it skip the coverage run and run the light suite. */
const wasLight = (jobs: ReadonlyMap<string, Job>): boolean =>
  ran(jobs, 'light-suite') && jobs.get('schema')?.conclusion === 'skipped';

/**
 * The newest `ci` run of `event` on `head`, or '' when there is none. A pull request's must be finished. The queue's need
 * not be: the queue moves main when `verify` passes, whatever job outside it still runs, and who reads the run asks whether
 * `verify` succeeded, which is after every job it judges ended.
 */
const newestRun = (
  repository: string,
  head: string,
  event: 'merge_group' | 'pull_request',
  spawn: Run,
): string =>
  ask(spawn, [
    `repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=${event}&per_page=20`,
    '--jq',
    `[.workflow_runs[]${event === 'pull_request' ? ' | select(.status == "completed")' : ''}] | sort_by(.created_at) | last | .id // empty`,
  ]);

/** The jobs of a run, or of one attempt of it (`<run>/attempts/<n>`), by name. */
const jobsOf = (repository: string, id: string, spawn: Run): Map<string, Job> => {
  const ended = (step: string): string =>
    `[.steps[]? | select(.name == ${JSON.stringify(step)}) | .conclusion]`;
  const succeeded = (step: string): string => `\\(${ended(step)} | any(. == "success"))`;
  return new Map(
    ask(spawn, [
      `repos/${repository}/actions/runs/${id}/jobs`,
      '--paginate',
      '--jq',
      `.jobs[] | "\\(.name)\\t\\(.conclusion)\\t${succeeded(REUSED_STEP)}\\t\\(${ended(MEASURING_STEP)} | first // "")\\t${succeeded(UNCHANGED_STEP)}\\t${succeeded(SERVER_ONLY_STEP)}\\t${succeeded(UNJUDGED_STEP)}"`,
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name = '', conclusion = '', reused, measuring = '', asked, serverOnly, unjudged] =
          line.split('\t');
        return [
          name,
          {
            conclusion,
            reused: reused === 'true',
            measuring,
            asked: asked === 'true',
            serverOnly: serverOnly === 'true',
            unjudged: unjudged === 'true',
          },
        ] as const;
      }),
  );
};

/** Whether GitHub listed every job it says the run, or the attempt, has: one it left out may be the one that failed. */
const allListed = (
  repository: string,
  id: string,
  jobs: ReadonlyMap<string, Job>,
  spawn: Run,
): boolean =>
  ask(spawn, [`repos/${repository}/actions/runs/${id}/jobs?per_page=1`, '--jq', '.total_count']) ===
  String(jobs.size);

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
  return wasLight(jobs) ? { kind: 'light', base } : null;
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
    if (jobs.get('verify')?.conclusion !== 'success' || !wasLight(jobs)) return false;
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

/** The queue's branch for a pull request into main, and nothing longer or shorter: `…/main/pr-<number>-<base>`. */
const QUEUE_BRANCH = /^gh-readonly-queue\/main\/pr-(\d+)-([0-9a-f]{40,64})$/;

/** What a queue entry leaves out when it is proved: each must have run and succeeded in the run that stands for it. */
const LEFT_OUT = [...HEAVY, 'schema-area', 'api-measurements', 'cohort-measurements'] as const;

interface PullRequest {
  readonly head: string;
  readonly branch: string;
  readonly repository: string | null;
  readonly base: string;
}

interface PullRequestRun {
  readonly id: number;
  readonly status: string;
  readonly attempt: number;
  readonly created_at: string;
  readonly repository: string | null;
  readonly pulls: readonly { readonly number: number; readonly base: string }[];
}

/** A run of the pull request's branch: what content it was of, and how it ended. */
interface BranchRun {
  readonly id: number;
  readonly tree: string | null;
  readonly status: string;
  readonly conclusion: string | null;
  readonly attempt: number;
}

/** The run that stands for a queue entry, or why none does. */
export type PullRequestProof = { readonly run: string } | { readonly refused: string };

/**
 * Whether the pull request's own run proved exactly what this queue entry would run (D-469): the entry's tree is the tree
 * of the pull request's head, and that head was run once, this ISO week, on that very tree, with every job the entry
 * would leave out run and green. No other run of the branch, of any commit with that tree, ended otherwise. GitHub's record of the run is the evidence.
 *
 * The run checked out the pull request merged into main as main was, which GitHub does not report. It was the head's
 * tree, because the head is built on the entry's base, which holds every commit main had then: merging what a branch
 * already holds changes nothing. That is why the base branch must have been main since the run began.
 *
 * Whatever is not certain is a refusal, which is the full run, and so is an answer GitHub did not give.
 */
export const pullRequestProof = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run,
  now: Date,
): PullRequestProof => {
  const refused = (why: string): PullRequestProof => ({ refused: why });
  if (environment['REUSE'] === 'off') return refused('CI_PROOF_REUSE is off');
  const repository = environment['REPOSITORY'] ?? '';
  const number = QUEUE_BRANCH.exec(environment['BRANCH'] ?? '')?.[1];
  if (number === undefined) return refused('the branch is not a queue entry of a pull request');
  try {
    const pull = JSON.parse(
      ask(spawn, [
        `repos/${repository}/pulls/${number}`,
        '--jq',
        '{head: .head.sha, branch: .head.ref, repository: .head.repo.full_name, base: .base.ref} | tojson',
      ]),
    ) as PullRequest;
    if (pull.repository !== repository) return refused('its pull request is from a fork');
    if (pull.base !== 'main') return refused('its pull request does not merge into main');
    const { head } = pull;
    const tree = treeOfCommit(repository, environment['COMMIT'] ?? '', spawn);
    if (tree === '' || treeOfCommit(repository, head, spawn) !== tree) {
      return refused('its tree is not the tree of its pull request');
    }
    const built = ask(spawn, [
      `repos/${repository}/compare/${environment['BASE_SHA'] ?? ''}...${head}`,
      '--jq',
      '.status',
    ]);
    if (built !== 'ahead') return refused('its pull request is not built on the commit it is on');

    const runs = ask(spawn, [
      `repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=20`,
      '--jq',
      '.workflow_runs[] | {id, status, attempt: .run_attempt, created_at, repository: .head_repository.full_name, pulls: [.pull_requests[] | {number, base: .base.ref}]} | tojson',
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as PullRequestRun);
    const [proving] = runs;
    // Two runs of one head are two answers, or the runs of two pull requests: neither says which one to believe.
    if (proving === undefined || runs.length > 1) {
      return refused(`its head has ${String(runs.length)} runs, not one`);
    }
    const run = String(proving.id);
    if (proving.status !== 'completed') return refused(`its run ${run} is not finished`);
    if (proving.repository !== repository) return refused(`its run ${run} is of a fork`);
    const [ranFor] = proving.pulls;
    if (
      proving.pulls.length !== 1 ||
      String(ranFor?.number) !== number ||
      ranFor?.base !== 'main'
    ) {
      return refused(`its run ${run} is not of this pull request into main alone`);
    }
    // Green after red is a tree that answered both ways: one of the two is wrong, and the queue finds out which.
    if (proving.attempt !== 1) {
      return refused(`its run ${run} was run again: attempt ${String(proving.attempt)}`);
    }
    // The same, when the red was another commit's: an amend without a change makes a new head of the same tree, and its
    // run is a first attempt. A list GitHub cut short at its hundred, or without the run itself, is not the whole answer.
    const [total, ...listed] = ask(spawn, [
      `repos/${repository}/actions/workflows/ci.yml/runs?branch=${encodeURIComponent(pull.branch)}&event=pull_request&per_page=100`,
      '--jq',
      '.total_count, (.workflow_runs[] | {id, tree: .head_commit.tree_id, status, conclusion, attempt: .run_attempt} | tojson)',
    ]).split('\n');
    const branchRuns = listed.map((line) => JSON.parse(line) as BranchRun);
    if (
      total !== String(branchRuns.length) ||
      !branchRuns.some((one) => one.id === proving.id) ||
      branchRuns.some((one) => typeof one.tree !== 'string')
    ) {
      return refused('the runs of its branch are not all listed with their trees');
    }
    const disagreeing = branchRuns.find(
      (one) =>
        one.id !== proving.id &&
        one.tree === tree &&
        (one.status !== 'completed' || one.conclusion !== 'success' || one.attempt !== 1),
    );
    if (disagreeing !== undefined) {
      return refused(
        `its branch's run ${String(disagreeing.id)} of the same tree did not end green the first time`,
      );
    }
    const began = new Date(proving.created_at);
    if (isoWeek(began) !== isoWeek(now)) return refused(`its run ${run} is of another week`);
    const retargeted = ask(spawn, [
      `repos/${repository}/issues/${number}/events`,
      '--paginate',
      '--jq',
      '.[] | select(.event == "base_ref_changed" or .event == "automatic_base_change_succeeded") | .created_at',
    ])
      .split('\n')
      .filter(Boolean);
    if (!retargeted.every((moment) => Date.parse(moment) < began.getTime())) {
      return refused(`its pull request was given another base after its run ${run} began`);
    }

    const attempt = `${run}/attempts/1`;
    const jobs = jobsOf(repository, attempt, spawn);
    if (!allListed(repository, attempt, jobs, spawn)) {
      return refused(`the jobs of its run ${run} are not all listed`);
    }
    if ([...jobs.values()].some((job) => job.reused)) {
      return refused(`a job of its run ${run} only reused a proof`);
    }
    const unjudged = [...jobs].find(([, job]) => job.unjudged)?.[0];
    if (unjudged !== undefined) {
      return refused(
        `${unjudged} of its run ${run} had no time to judge a number: the queue has to`,
      );
    }
    const missing = ['verify', ...LEFT_OUT].find((name) => !ran(jobs, name));
    if (missing !== undefined) return refused(`${missing} did not run and pass in its run ${run}`);
    return { run };
  } catch (error) {
    return refused(
      `GitHub could not be read: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
};

export interface MeasuringLeg {
  readonly project: string;
  readonly shard: number;
}

/** What the queue's run of a commit settles for main's push of it. */
export interface QueueMeasurements {
  /** The queue ran the modules' smoke and the changed mutations: neither compares with anything of main's. */
  readonly settled: boolean;
  /** The run that stands for main's measurements, whether it took any (a light one does not) and the legs that did; or why main measures. */
  readonly verdict:
    | { readonly run: string; readonly measured: boolean; readonly legs: readonly MeasuringLeg[] }
    | { readonly refused: string };
}

const MEASURING_LEG = /^browser \(([a-z-]+), measurements, (\d+)\)$/;

/** The unexpired artifacts of a run; a list GitHub cut short is an error. */
const artifactsOf = (repository: string, id: string, spawn: Run): ReadonlySet<string> => {
  const [total, ...listed] = ask(spawn, [
    `repos/${repository}/actions/runs/${id}/artifacts?per_page=100`,
    '--jq',
    '.total_count, (.artifacts[] | "\\(.name)\\t\\(.expired)")',
  ]).split('\n');
  if (total !== String(listed.length)) throw new Error('the artifacts are not all listed');
  return new Set(
    listed.flatMap((line) => {
      const [name = '', expired] = line.split('\t');
      return expired === 'false' ? [name] : [];
    }),
  );
};

/**
 * Whether main's push of `commit` can take the measurements of the queue's run of it instead of its own (D-472): the same
 * commit, measured once. The queue compared it with the commit the entry was built on, so that commit must have passed on
 * main itself: promoted over a base that did not, the base's regression would become what the next change is held to (#73).
 * Every leg that took numbers must have kept them, and a leg keeps them only when they held against main's history: a
 * machine so slow that main had to be measured beside it (D-443) feeds no history, and main measures. So it does after a leg
 * that measured only what waits for the server (D-505).
 *
 * A light entry was not measured and has no code to be: main keeps its base's baseline. Whatever is not certain is measured.
 */
export const queueMeasurements = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run,
): QueueMeasurements => {
  let settled = false;
  const refused = (why: string): QueueMeasurements => ({ settled, verdict: { refused: why } });
  if (environment['REUSE'] === 'off') return refused('the switch CI_PROOF_REUSE is off');
  const repository = environment['REPOSITORY'] ?? '';
  try {
    const run = newestRun(repository, environment['COMMIT'] ?? '', 'merge_group', spawn);
    if (run === '') return refused('the queue has no run of this commit');
    const jobs = jobsOf(repository, run, spawn);
    if (jobs.get('verify')?.conclusion !== 'success') {
      return refused(`the queue's run ${run} did not pass`);
    }
    if (!allListed(repository, run, jobs, spawn)) {
      return refused(`the jobs of the queue's run ${run} are not all listed`);
    }
    settled = ran(jobs, 'modules') && ran(jobs, 'mutations-changed');
    const branch = ask(spawn, [`repos/${repository}/actions/runs/${run}`, '--jq', '.head_branch']);
    const base = QUEUE_BRANCH.exec(branch)?.[2];
    if (base === undefined) return refused(`the queue's run ${run} does not say its base`);
    if (!provedOnMain(repository, base, spawn)) {
      return refused(`the commit the queue compared with, ${base}, did not pass on main`);
    }
    if (wasLight(jobs)) return { settled, verdict: { run, measured: false, legs: [] } };
    const missing = ['browser', 'api-measurements', 'cohort-measurements'].find(
      (name) => !ran(jobs, name),
    );
    if (missing !== undefined) {
      return refused(`${missing} did not run and pass in the queue's run ${run}`);
    }
    const measuring = [...jobs].filter(([name]) => MEASURING_LEG.test(name));
    if (measuring.length === 0) return refused(`the queue's run ${run} has no measuring leg`);
    // A leg measured, or it says that it had nothing to: steps GitHub did not give say neither.
    const silent = measuring.find(
      ([, job]) => job.measuring !== 'success' && !(job.measuring === 'skipped' && job.asked),
    );
    if (silent !== undefined) {
      return refused(`${silent[0]} of the queue's run ${run} does not say whether it measured`);
    }
    const partial = measuring.find(([, job]) => job.serverOnly);
    if (partial !== undefined) {
      return refused(
        `${partial[0]} of the queue's run ${run} measured only what waits for the server`,
      );
    }
    const legs = measuring.flatMap(([name, job]) => {
      const [, project = '', shard] = MEASURING_LEG.exec(name) ?? [];
      return job.measuring === 'success' ? [{ project, shard: Number(shard) }] : [];
    });
    const kept = artifactsOf(repository, run, spawn);
    const lost = legs.find((leg) => !kept.has(measurementsOf(leg)));
    if (lost !== undefined) {
      return refused(`the queue's run ${run} kept no ${measurementsOf(lost)}`);
    }
    return { settled, verdict: { run, measured: true, legs } };
  } catch (error) {
    return refused(
      `GitHub could not be read: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
};

/** The lines CI reads: written to `GITHUB_OUTPUT` when there is one, and returned. */
export const main = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
  now: Date = new Date(),
): string => {
  const event = environment['EVENT'] ?? '';
  const repository = environment['REPOSITORY'] ?? '';
  let light = false;
  let reuse = false;
  let measured = false;
  const forMain: string[] = [];
  if (event === 'pull_request') {
    light = isLight(filesWithPatches(repository, environment['NUMBER'] ?? '', spawn));
  } else if (event === 'merge_group') {
    light = queueIsLight(
      repository,
      environment['BASE_SHA'] ?? '',
      environment['COMMIT'] ?? '',
      spawn,
    );
    if (!light) {
      const proof = pullRequestProof(environment, spawn, now);
      reuse = 'run' in proof;
      measured = reuse;
      console.error(
        'run' in proof
          ? `scope — the pull request's run ${proof.run} proved this very tree: it stands for this entry`
          : `scope — every job runs: ${proof.refused}`,
      );
    }
  } else if (event === 'push' && environment['BRANCH'] === 'main') {
    reuse = reuses(repository, environment['COMMIT'] ?? '', spawn);
    const { settled, verdict } = queueMeasurements(environment, spawn);
    // A light entry has a run and nothing to promote: main's baseline stays its base's.
    const promoted = 'run' in verdict && verdict.measured ? verdict : { run: '', legs: [] };
    measured = 'run' in verdict;
    forMain.push(
      `settled=${String(settled)}`,
      `promote=${promoted.run}`,
      `legs=${JSON.stringify(promoted.legs)}`,
    );
    console.error(
      'run' in verdict
        ? `scope — the queue's run ${verdict.run} ${verdict.measured ? 'measured this commit' : 'found no code to measure in this commit'}: main does not measure it`
        : `scope — main measures: ${verdict.refused}`,
    );
  }
  const lines = [
    `light=${String(light)}`,
    `reuse=${String(reuse)}`,
    `measured=${String(measured)}`,
    ...forMain,
  ].join('\n');
  const output = environment['GITHUB_OUTPUT'];
  if (output !== undefined) appendFileSync(output, `${lines}\n`);
  return lines;
};

if (import.meta.main) console.log(main(process.env));
