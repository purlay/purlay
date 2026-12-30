/**
 * A job is not run again on inputs a trusted run already proved (D-399). Each proven job leg fingerprints what it
 * reads — every tracked file but those its family provably never reads, by path, mode and blob, with the runner's
 * image — and asks whether a run GitHub vouches for passed that exact leg on that exact fingerprint this week. If one
 * did, the leg does none of its work and says which run stands for it; if none did, it does the work and, when it
 * succeeds, keeps a proof for the next run.
 *
 * A proof is an Actions cache entry, `<key>-<run>-<attempt>`, with nothing in it worth reading: what makes it a proof
 * is what GitHub says about it, never what it holds. GitHub sets the ref an entry was written on, and the run's event,
 * workflow, repository and commit, and the job's conclusion and steps; those are what this believes, read through the
 * API. On main and in the queue the run's own commit is fingerprinted again, so an entry is only an index to a run:
 *
 * - **main and the merge queue** are believed by every run: what runs there was reviewed and approved.
 * - **a pull request's own earlier runs** are believed by that pull request alone. Its code may have written any key it
 *   liked, so neither the queue nor main ever believes one: what lands is proven by the queue's own runs.
 * - a proof is a job that *ran*: a job that only reused a proof proves nothing further, so there are no chains.
 * - the week is in the key, so the first run of every ISO week proves each leg again from nothing: what a fingerprint
 *   misses (the date, the network, a runner change within an image family) is met within a week.
 *
 * Anything GitHub does not answer, or answers in a shape not expected, is no proof: the job runs.
 *
 *   bun run ci:proof        in a proven job: writes `key=…`, `reused=…` and `run=…` to its output
 */
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, type Run } from './ci-changes';
import { filesOfJob, isFollowed, type NARROWED } from './job-scripts';

/** The name of the step a proven leg runs instead of its work; `ci-scope.ts` reads it to tell a leg that ran. */
export const REUSED_STEP = 'an earlier run proved this job on the same inputs';

/** Bumped when what a fingerprint covers changes, so no proof of the old meaning is believed. */
const VERSION = 'v1';

/** The workflow whose runs keep proofs. */
const WORKFLOW = '.github/workflows/ci.yml';

/** What every proven job reads, whatever its family: no family may leave one out (a test holds it). */
export const ALWAYS = [
  '.github/workflows/ci.yml',
  '.github/actions/browsers/action.yml',
  'bun.lock',
  'package.json',
  'bunfig.toml',
  'docker-compose.yml',
  'tsconfig.json',
  'scripts/ci-proof.ts',
  'scripts/ci-images.ts',
] as const;

/** One kind of file a family never reads, and why that is so. */
interface Rule {
  readonly glob: string;
  /** Which of those files the family does read, as a glob: a plain path here would be a file every job runs (`filesOfJob`). */
  readonly except?: string;
  readonly why: string;
}

/**
 * The documents that record history and plans, which no running code or test reads but `check:docs` and the `scripts`
 * tests. Not `docs/design/`: the tokens' generator writes `docs/design/tokens.md`.
 */
const WORKING_DOCUMENTS: readonly Rule[] = [
  'docs/plans/**',
  'docs/specs/**',
  'docs/spikes/**',
  'docs/runbooks/**',
].map((glob) => ({
  glob,
  why: 'plans, specs, spikes and runbooks are read by `check:docs` and the `scripts` tests only',
}));

const DECISIONS: Rule = {
  glob: 'docs/decisions/**',
  why: 'the decision record is read by `check:docs`, the `scripts` tests and two `api` tests, none of them in this family',
};

const MUTATIONS: Rule = {
  glob: 'scripts/mutations/**',
  why: 'the mutation list is applied by `mutations-changed` and the weekly run; nothing else imports it',
};

/** The list alone: `scripts/size-ceilings.mjs`, which reads it, stays an input like every other script. */
const SIZE_CEILINGS: Rule = {
  glob: 'scripts/size-ceilings.json',
  why: 'the size ceilings are read by lint, `size:ratchet`, `size:lower` and `verify:enforcement`: `static` and the `scripts` tests run those, no proven job does',
};

/** Not the package's `package.json` or `tsconfig.json`: what a job's install runs is an input. */
const TOKEN_VALUES: Rule = {
  glob: 'packages/tokens/{src/**,tokens.json,exceptions.json,scale-debt.json,README.md}',
  why: 'the visual values: the client and the tokens’ own commands load them; in the API only the contract bundle does, a tool',
};

/** The client built, the API and its seed started, Playwright's `*.e2e.ts` run: what none of that reads. */
const BROWSER_TESTS: readonly Rule[] = [
  {
    glob: '**/*.test.{ts,tsx}',
    why: 'Playwright runs `*.e2e.ts` only, the build bundles what the client imports, and no source imports a `bun test` file',
  },
  {
    glob: '**/__snapshots__/*.snap',
    why: "`bun test`'s snapshots; the browser baselines are images, and stay inputs",
  },
  DECISIONS,
  ...WORKING_DOCUMENTS,
  MUTATIONS,
  SIZE_CEILINGS,
];

/** Of the browser tests, those that write a measurement. */
const MEASURING_TESTS: readonly Rule[] = [
  ...BROWSER_TESTS,
  {
    glob: 'apps/web/e2e/__snapshots__/**',
    why: 'the baselines of screenshots, which no measuring test takes',
  },
  {
    glob: 'docs/{*.md,design/**,product/**,changelog/unreleased/**}',
    why: 'of the documents the build carries the notes of the released versions alone, and the running API none',
  },
  {
    glob: '*.md',
    why: 'the documents at the top of the repository, which neither the client nor the running API reads',
  },
];

/**
 * Of the server's code (`apps/api/src`), what decides which screens, doors and controls a client draws: the flags and their
 * defaults, which modules run and who is entitled to them, what a person may do, how much a page holds, and the answers made
 * of those. A change here can change what is drawn by an unchanged client, so it is one of the client's inputs (D-505).
 */
// Globs, every one: a plain path written here would be taken for a file this job runs (`filesOfJob`).
export const DECIDES_WHAT_IS_DRAWN: readonly string[] = [
  '{index,composition,realtime/module-set,features/projects/gate}.ts',
  'platform/{config,pagination,suspended-modules,entitled-workspaces,workspace-access,workspace-access-facts}.ts',
  'platform/module-kit/**',
  'ingress/http/{app,server,route-context,module-routes,client-info,client-policy,auth-methods,setup,workspaces}.ts',
  'ingress/http/routes/**',
  'modules/{entitlements,setup}/**',
  'modules/workspaces/{workspaces,creators,guest-access,guest-readiness}.ts',
  'features/*/module.ts',
  'features/*/http/wiring.ts',
  'features/chat/channels/{access-capabilities,access-projection,guest-scope}.ts',
];

/**
 * What `bun test` loads of the client before every test file, whoever's: the preloads of `bunfig.toml` that are the
 * client's, and what they import. A family whose job runs `bun test` and leaves the client out takes these back; a test
 * reads `bunfig.toml` and holds this to it (#2580).
 */
// A glob: a plain path written here would be taken for a file every job runs (`filesOfJob`).
const CLIENT_PRELOADS =
  'apps/web/src/testing/{dom-first,dom-preload,element-words,radix-preload}.ts';

/**
 * The families of proven jobs and what each never reads. Everything else is an input, a file added tomorrow included:
 * a rule here is a claim about every file it matches, so it is narrow, and says why.
 */
export const FAMILIES = {
  // The Chromium suites and WebKit.
  browser: BROWSER_TESTS,
  // The tests that write a measurement (D-496). Of the other browser tests, `MEASURED_BY` says.
  'browser-measurements': MEASURING_TESTS,
  // What the browser measures of a client that is main's (D-505): of the inputs above, the server's own code is not one. What a
  // change to it can slow is named beside the numbers (`waitsForServer`, `budget-browser.ts`), and is measured.
  'client-measurements': [
    ...MEASURING_TESTS,
    {
      glob: 'apps/api/src/**',
      except: `apps/api/src/{cli/**,testing/**,${DECIDES_WHAT_IS_DRAWN.join(',')}}`,
      why: 'the API: the client imports none of it, and what it sends is by contracts of `packages/types`, which stay an input like the seed and the budget itself. Not the files that decide what is drawn (`DECIDES_WHAT_IS_DRAWN`)',
    },
  ],
  // The integration suites of `apps/api` and `packages/db` in each cell that lacks a module: no browser, no client test.
  'module-suites': [
    {
      glob: 'apps/web/**',
      except: CLIENT_PRELOADS,
      why: 'the client, its tests and the browser tests: an integration suite starts the API without a client, and of the client its `bun test` process loads the preloads alone',
    },
    {
      ...DECISIONS,
      why: 'the decision record is read by the module generator’s integration test, which needs chat and projects: no cell of this job runs both',
    },
    ...WORKING_DOCUMENTS,
    MUTATIONS,
    SIZE_CEILINGS,
  ],
  // The API's latency against the base measured on the same runner: a real API and database, no client, no test file,
  // nothing the processes it starts do not import (D-442; `ci-proof.test.ts` walks their imports).
  'api-measurements': [
    {
      glob: 'apps/web/**',
      why: 'the latency is measured on the API’s sockets, and the API it starts serves no client',
    },
    {
      glob: '**/*.test.{ts,tsx}',
      why: 'the measurement starts the API and drives it; no `bun test` file is loaded',
    },
    { glob: '**/__snapshots__/*.snap', why: "`bun test`'s snapshots" },
    {
      glob: 'docs/**',
      why: 'the running API reads no document: only the contract bundle and the module generator do, which are tools',
    },
    {
      glob: '*.md',
      why: 'the documents at the top of the repository, which the running API does not read either',
    },
    TOKEN_VALUES,
    {
      glob: 'apps/api/src/testing/module-new/templates/**',
      why: 'the files `module:new` copies into a new module; only the generator reads them',
    },
    {
      glob: 'apps/api/src/cli/budget-{browser,browser-*,in-turn}.ts',
      why: 'the browser’s budget and the rule of what is measured in turn, run by the browser legs and the cohort’s job; nothing the latency job starts imports them',
    },
    MUTATIONS,
    SIZE_CEILINGS,
  ],
  // The workspace cohort against main's on the same runner (D-505): one integration test of the API, in processes of its own.
  'cohort-measurements': [
    {
      glob: 'apps/web/**',
      except: CLIENT_PRELOADS,
      why: 'the API’s own socket hub delivers the cohort inside a `bun test` process, which loads those of the client and no more (`bunfig.toml`)',
    },
    {
      glob: '**/*.test.{ts,tsx}',
      except: 'apps/api/src/ingress/ws/workspace-delivery-batch.integration.test.{ts,tsx}',
      why: 'the command runs that one test file by its path, and no `bun test` file imports another',
    },
    {
      // Source alone: who reads a script's data is not looked for. A script the job gains changes the job, which measures.
      glob: 'scripts/**/*.{ts,mjs,sh,py}',
      except: 'scripts/{ci-changes,ci-images,ci-latency-reference,ci-proof,job-scripts}.ts',
      why: 'the job runs those, which start the database and find main; what is measured is the API’s code, which imports no script',
    },
    TOKEN_VALUES,
    {
      glob: '**/__snapshots__/*.snap',
      why: "`bun test`'s snapshots, which that one test has none of",
    },
    {
      glob: 'docs/**',
      why: 'neither the running API nor that test reads a document: only the contract bundle and the module generator do',
    },
    {
      glob: '*.md',
      why: 'the documents at the top of the repository, which neither the API nor that test reads',
    },
    SIZE_CEILINGS,
  ],
  // The `web` area of the suite: `apps/web`'s `bun test` files, which load the client and the packages.
  'schema-web': [
    {
      glob: 'apps/api/**',
      why: 'the client and its tests import the packages, never the API: only the browser tests (`apps/web/e2e`) start it',
    },
    {
      glob: 'apps/web/e2e/**',
      why: 'the browser tests: `bun test` finds `*.test`/`*.spec` files and there is none there, and no client test imports one',
    },
    {
      glob: 'scripts/**/*.test.ts',
      why: 'the `scripts` area’s own tests, which no client test imports',
    },
    {
      glob: '**/*.integration.test.ts',
      why: 'the integration suites belong to the `api`, `projects` and `scripts` areas',
    },
    DECISIONS,
    ...WORKING_DOCUMENTS,
    MUTATIONS,
    SIZE_CEILINGS,
  ],
} as const satisfies Record<string, readonly Rule[]>;

export type Family = keyof typeof FAMILIES;

const isFamily = (name: string): name is Family => Object.hasOwn(FAMILIES, name);

const GLOBS = new Map<string, Bun.Glob>();
const globOf = (pattern: string): Bun.Glob => {
  const known = GLOBS.get(pattern);
  if (known !== undefined) return known;
  const made = new Bun.Glob(pattern);
  GLOBS.set(pattern, made);
  return made;
};

/** Whether `family` never reads `path`. */
export const excludes = (family: Family, path: string): boolean =>
  (FAMILIES[family] as readonly Rule[]).some(
    ({ glob, except }) =>
      globOf(glob).match(path) && !(except !== undefined && globOf(except).match(path)),
  );

export interface TrackedFile {
  readonly mode: string;
  readonly blob: string;
  readonly path: string;
}

const INDEX_ENTRY = /^(\d{6}) ([0-9a-f]{40,64}) \d\t(.+)$/s;

/** `git ls-files --stage -z`, read: every tracked file's mode, blob and path. A line it cannot read is a refusal. */
export const parseIndex = (text: string): TrackedFile[] =>
  text
    .split('\u0000')
    .filter((entry) => entry !== '')
    .map((entry) => {
      const match = INDEX_ENTRY.exec(entry);
      if (match === null) throw new Error(`not a line of git's index: ${JSON.stringify(entry)}`);
      const [, mode = '', blob = '', path = ''] = match;
      return { mode, blob, path };
    });

/**
 * The fingerprint of what one leg reads: its family's files, sorted by path, each as mode, blob and path, after the
 * version, the family, the leg and the runner image. Two runs with the same fingerprint ran the same job definition (the
 * workflow is one of the files) on the same bytes, on the same image family.
 */
export const fingerprint = (input: {
  readonly files: readonly TrackedFile[];
  readonly family: Family;
  readonly leg: string;
  readonly runner: string;
}): string => {
  const hash = createHash('sha256');
  hash.update(`${VERSION}\u0000${input.family}\u0000${input.leg}\u0000${input.runner}\u0000`);
  const read = input.files
    .filter((file) => !excludes(input.family, file.path))
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of read) hash.update(`${file.mode} ${file.blob}\t${file.path}\u0000`);
  return hash.digest('hex');
};

/** The ISO week of a moment, in UTC: `2026-W50`. */
export const isoWeek = (moment: Date): string => {
  const day = new Date(
    Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate()),
  );
  // The Thursday of this week decides the year the week belongs to.
  const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${String(day.getUTCFullYear())}-W${String(week).padStart(2, '0')}`;
};

/** The key a proof of a leg's fingerprint is kept under, this week; the run and attempt follow it. */
export const proofKey = (input: {
  readonly week: string;
  readonly leg: string;
  readonly fingerprint: string;
}): string => {
  const leg = input.leg
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  return `ci-proof-${VERSION}-${input.week}-${leg}-${input.fingerprint}`;
};

export interface Context {
  readonly event: string;
  /** The pull request's number, on a `pull_request` run. */
  readonly number?: string | undefined;
}

const MAIN = 'refs/heads/main';
/** Whole-string: a prefix, a suffix or a deeper path is no queue ref. */
const QUEUE = /^refs\/heads\/gh-readonly-queue\/main\/[^/]+$/;
const PULL = /^refs\/pull\/(\d+)\/merge$/;

/** Whether a run in `context` believes a proof GitHub says was kept on `ref`. */
export const trusts = (ref: string, context: Context): boolean => {
  if (ref === MAIN || QUEUE.test(ref)) return true;
  const pull = PULL.exec(ref)?.[1];
  return (
    pull !== undefined &&
    context.event === 'pull_request' &&
    context.number !== undefined &&
    context.number !== '' &&
    pull === context.number
  );
};

/** The event a run that keeps a proof on `ref` has: anything else on that ref is not this workflow's proof. */
const eventOf = (ref: string): string =>
  ref === MAIN ? 'push' : QUEUE.test(ref) ? 'merge_group' : 'pull_request';

const ask = (spawn: Run, args: readonly string[]): string => {
  const done = spawn(['gh', 'api', ...args]);
  if (done.exitCode !== 0) throw new Error(`gh api ${args.join(' ')} failed: ${done.stderr}`);
  return done.stdout.trim();
};

const linesOf = (text: string): unknown[] =>
  text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as unknown);

const fieldOf = (value: unknown, name: string): unknown =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;

export interface Proof {
  readonly run: string;
  readonly attempt: string;
}

interface Lookup {
  readonly repository: string;
  /** The key without the run and attempt: the exact fingerprint of this leg, this week. */
  readonly prefix: string;
  /** The leg as GitHub names its check: `module-suites (chat)`. */
  readonly leg: string;
  /** The ISO week in the key: the proving run must have begun in it. */
  readonly week: string;
  /** The step that does the leg's work: it must have succeeded, not been skipped, in the proving attempt. */
  readonly workStep: string;
  /** An artifact the leg hands on, which the proving job must have uploaded and the run still have. */
  readonly artifact?: string | undefined;
  readonly context: Context;
  /** What the fingerprint is made of, to make it again from the proving run's own commit. */
  readonly family: Family;
  readonly runner: string;
  readonly fingerprint: string;
}

/**
 * Whether the commit a run checked out has, for this family, exactly the inputs fingerprinted here: its tree as GitHub
 * lists it, fingerprinted again. On main and in the queue the run's `head_sha` is the commit it ran on, so a cache entry
 * is only an index: one that names a green run of other inputs, whoever wrote it, proves nothing. A tree GitHub cuts
 * short is no answer.
 */
const sameInputs = (lookup: Lookup, commit: string, spawn: Run): boolean => {
  const files = treeOf(lookup.repository, commit, spawn);
  return (
    files.length > 0 &&
    fingerprint({ files, family: lookup.family, leg: lookup.leg, runner: lookup.runner }) ===
      lookup.fingerprint
  );
};

/** A commit's files as GitHub lists its tree; a tree GitHub cuts short, or anything not a commit, is a refusal. */
const treeOf = (repository: string, commit: string, spawn: Run): TrackedFile[] => {
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error(`not a commit: "${commit}"`);
  return linesOf(
    ask(spawn, [
      `repos/${repository}/git/trees/${commit}?recursive=1`,
      '--jq',
      'if .truncated then error("the tree is truncated") else (.tree[] | select(.type == "blob" or .type == "commit") | {mode, sha, path} | tojson) end',
    ]),
  ).map((entry) => {
    const [mode, blob, path] = [
      fieldOf(entry, 'mode'),
      fieldOf(entry, 'sha'),
      fieldOf(entry, 'path'),
    ];
    if (typeof mode !== 'string' || typeof blob !== 'string' || typeof path !== 'string') {
      throw new Error('a tree entry GitHub sent is not a file');
    }
    return { mode, blob, path };
  });
};

/** Whether a moment GitHub gave is inside [from, to]; a moment that is not a date is outside. */
const within = (moment: unknown, from: unknown, to: unknown): boolean => {
  const [at, start, end] = [moment, from, to].map((value) =>
    typeof value === 'string' ? Date.parse(value) : Number.NaN,
  ) as [number, number, number];
  return at >= start && at <= end;
};

/**
 * Whether the attempt `proof` names, of a run GitHub vouches for, on `ref`, began in the week of the key, and ran `leg`
 * with its work step succeeded. Everything is read for that attempt: the run, its jobs and the artifact's time are the
 * ones of the attempt the key names, never of the run's latest.
 */
const vouched = (lookup: Lookup, ref: string, proof: Proof, spawn: Run): boolean => {
  const base = `repos/${lookup.repository}/actions/runs/${proof.run}`;
  const attempt = `${base}/attempts/${proof.attempt}`;
  const workflowRun = JSON.parse(
    ask(spawn, [
      attempt,
      '--jq',
      '{event, path, repository: .repository.full_name, head_sha, run_started_at} | tojson',
    ]),
  ) as unknown;
  if (
    fieldOf(workflowRun, 'event') !== eventOf(ref) ||
    fieldOf(workflowRun, 'path') !== WORKFLOW ||
    fieldOf(workflowRun, 'repository') !== lookup.repository
  ) {
    return false;
  }
  // The key names the week; a run that began in another one is not the run that wrote it, or wrote it a week late.
  const startedAt = fieldOf(workflowRun, 'run_started_at');
  if (typeof startedAt !== 'string' || Number.isNaN(Date.parse(startedAt))) return false;
  if (isoWeek(new Date(startedAt)) !== lookup.week) return false;
  // A pull request's run checked out a merge commit GitHub does not report, so its inputs cannot be made again here: a
  // pull request believes its own runs on their word, and nobody else ever does (`trusts`).
  if (eventOf(ref) !== 'pull_request') {
    const commit = fieldOf(workflowRun, 'head_sha');
    if (typeof commit !== 'string' || !sameInputs(lookup, commit, spawn)) return false;
  }
  const marker = JSON.stringify(REUSED_STEP);
  const work = JSON.stringify(lookup.workStep);
  const jobs = linesOf(
    ask(spawn, [
      `${attempt}/jobs`,
      '--paginate',
      '--jq',
      `.jobs[] | {name, conclusion, started_at, completed_at, reused: ([.steps[]? | select(.name == ${marker} and .conclusion == "success")] | length > 0), worked: ([.steps[]? | select(.name == ${work} and .conclusion == "success")] | length > 0)} | tojson`,
    ]),
  );
  const job = jobs.find((entry) => fieldOf(entry, 'name') === lookup.leg);
  if (fieldOf(job, 'conclusion') !== 'success' || fieldOf(job, 'reused') !== false) return false;
  // A job whose steps were all skipped concludes `success` too: only the work step's own success is a proof.
  if (fieldOf(job, 'worked') !== true) return false;
  if (lookup.artifact === undefined) return true;
  // An artifact belongs to the run, not to an attempt: this one is the attempt's when its job uploaded it.
  const uploads = ask(spawn, [
    `${base}/artifacts?name=${encodeURIComponent(lookup.artifact)}`,
    '--jq',
    '.artifacts[] | select(.expired | not) | .created_at',
  ]);
  return uploads
    .split('\n')
    .some((moment) => within(moment, fieldOf(job, 'started_at'), fieldOf(job, 'completed_at')));
};

const PROOF_SUFFIX = /^-(\d+)-(\d+)$/;

/** The newest proof of this exact leg and fingerprint a run in this context believes, or null. Never throws. */
export const findProof = (lookup: Lookup, spawn: Run = run): Proof | null => {
  let entries: unknown[];
  try {
    entries = linesOf(
      ask(spawn, [
        `repos/${lookup.repository}/actions/caches?key=${encodeURIComponent(lookup.prefix)}&sort=created_at&direction=desc&per_page=100`,
        '--jq',
        '.actions_caches[] | {key, ref} | tojson',
      ]),
    );
  } catch {
    return null;
  }
  for (const entry of entries) {
    const key = fieldOf(entry, 'key');
    const ref = fieldOf(entry, 'ref');
    if (typeof key !== 'string' || typeof ref !== 'string') continue;
    if (!key.startsWith(lookup.prefix) || !trusts(ref, lookup.context)) continue;
    const suffix = PROOF_SUFFIX.exec(key.slice(lookup.prefix.length));
    if (suffix === null) continue;
    const proof = { run: suffix[1] ?? '', attempt: suffix[2] ?? '' };
    try {
      if (vouched(lookup, ref, proof, spawn)) return proof;
    } catch {
      continue;
    }
  }
  return null;
};

/** The events whose runs look for a proof: each is judged by `trusts`. Any other event runs every leg. */
const LOOKS = new Set(['pull_request', 'merge_group', 'push']);

/** The lines CI reads: written to `GITHUB_OUTPUT` when there is one, and returned. */
export const main = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
  now: Date = new Date(),
): string => {
  const family = environment['PROOF_FAMILY'] ?? '';
  const leg = environment['PROOF_LEG'] ?? '';
  if (!isFamily(family))
    throw new Error(
      `PROOF_FAMILY must be one of ${Object.keys(FAMILIES).join(', ')}, got "${family}"`,
    );
  if (leg === '') throw new Error('PROOF_LEG is unset: the check this leg reports as');
  const workStep = environment['PROOF_WORK_STEP'] ?? '';
  if (workStep === '')
    throw new Error('PROOF_WORK_STEP is unset: the step that does this leg’s work');
  const index = spawn(['git', 'ls-files', '--stage', '-z']);
  if (index.exitCode !== 0) throw new Error(`git ls-files failed: ${index.stderr}`);
  // The image family and the architecture, as the runner sets them: a new image family is a new machine.
  const runner = `${environment['ImageOS'] ?? ''}/${environment['RUNNER_ARCH'] ?? ''}`;
  const fingerprinted = fingerprint({ files: parseIndex(index.stdout), family, leg, runner });
  const key = proofKey({ week: isoWeek(now), leg, fingerprint: fingerprinted });
  const event = environment['EVENT'] ?? '';
  const proof =
    environment['REUSE'] === 'off' || !LOOKS.has(event)
      ? null
      : findProof(
          {
            repository: environment['REPOSITORY'] ?? '',
            prefix: key,
            leg,
            week: isoWeek(now),
            workStep,
            artifact:
              environment['PROOF_ARTIFACT'] === '' ? undefined : environment['PROOF_ARTIFACT'],
            context: { event, number: environment['NUMBER'] },
            family,
            runner,
            fingerprint: fingerprinted,
          },
          spawn,
        );
  const lines = [`key=${key}`, `reused=${String(proof !== null)}`, `run=${proof?.run ?? ''}`].join(
    '\n',
  );
  const output = environment['GITHUB_OUTPUT'];
  if (output !== undefined && output !== '') appendFileSync(output, `${lines}\n`);
  return lines;
};

/**
 * The artifact a proven leg hands on (the `web` area's coverage), downloaded from the run that proved it to where the
 * leg would have written it, so what comes after judges it as it would this run's. A download that fails fails the leg.
 */
export const fetchArtifact = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
): void => {
  const proof = environment['PROOF_RUN'] ?? '';
  const artifact = environment['PROOF_ARTIFACT'] ?? '';
  if (!/^\d+$/.test(proof) || artifact === '') {
    throw new Error(
      `no proving run or artifact to download: run "${proof}", artifact "${artifact}"`,
    );
  }
  const done = spawn([
    'gh',
    'run',
    'download',
    proof,
    '--repo',
    environment['REPOSITORY'] ?? '',
    '--name',
    artifact,
    '--dir',
    environment['PROOF_ARTIFACT_PATH'] ?? artifact,
  ]);
  if (done.exitCode !== 0)
    throw new Error(`${artifact} of run ${proof} could not be downloaded: ${done.stderr}`);
};

/** The job of the browser’s measurements, and of its client’s alone. */
const BROWSER_MEASURING = {
  job: 'browser',
  playwright: 'apps/web/playwright.config.ts',
  folders: ['scripts/', 'apps/web/e2e/', 'apps/api/src/testing/'],
} as const;

/**
 * The families whose job says for itself which files of these folders it runs, with that job. The rest of them cannot move
 * what it measures: the job neither starts nor imports it, and what could change that — the job's definition, `package.json`,
 * a script it does run — is an input. Worked out by `filesOfJob` and not listed, so a script the job gains is an input at once.
 * So is every file there that is not source: nobody looks for who reads it.
 */
const MEASURED_BY: Partial<
  Record<
    Family,
    {
      readonly job: string;
      readonly playwright?: string;
      readonly folders: readonly (typeof NARROWED)[number][];
    }
  >
> = {
  'api-measurements': { job: 'api-measurements', folders: ['scripts/'] },
  // Its own rules name the scripts it runs: the walk cannot follow `module-needs.ts`, which reads sources by worked-out names.
  'cohort-measurements': { job: 'cohort-measurements', folders: [] },
  'browser-measurements': BROWSER_MEASURING,
  'client-measurements': BROWSER_MEASURING,
};

/** Whether `path` can move what `family` measures: what its rules leave in, and of those folders' source only what its job runs. */
const measuredInputs = (family: Family, files: typeof filesOfJob): ((path: string) => boolean) => {
  const measured = MEASURED_BY[family];
  if (measured === undefined) return () => true;
  const ran: ReadonlySet<string> =
    measured.folders.length === 0 ? new Set() : files(measured.job, measured.playwright);
  return (path) => {
    // The job runs in one workflow, whose own part in it is compared by itself (`sameJob`).
    if (path.startsWith('.github/workflows/')) return false;
    return (
      !measured.folders.some((folder) => path.startsWith(folder)) ||
      !isFollowed(path) ||
      ran.has(path)
    );
  };
};

/** What a workflow says of one job: its definition, and what the workflow sets for every job. */
const definitionOf = (workflow: string, job: string): string => {
  const read: unknown = Bun.YAML.parse(workflow);
  const definition = fieldOf(fieldOf(read, 'jobs'), job);
  if (definition === undefined) throw new Error(`the workflow has no job ${job}`);
  return JSON.stringify([fieldOf(read, 'env'), fieldOf(read, 'defaults'), definition]);
};

/**
 * Whether two versions of the workflow define the family's job alike: another job's steps move nothing this one measures. A
 * family without a job of its own is compared by the whole file.
 */
const sameJob = (
  family: Family,
  here: readonly TrackedFile[],
  base: readonly TrackedFile[],
  repository: string,
  spawn: Run,
): boolean => {
  const job = MEASURED_BY[family]?.job;
  if (job === undefined) return true;
  const [now, before] = [here, base].map(
    (files) => files.find(({ path }) => path === WORKFLOW)?.blob,
  );
  if (now === undefined || before === undefined) return false;
  if (now === before) return true;
  const read = spawn(['git', 'cat-file', 'blob', now]);
  if (read.exitCode !== 0) throw new Error(`git cat-file failed: ${read.stderr}`);
  const content = ask(spawn, [`repos/${repository}/git/blobs/${before}`, '--jq', '.content']);
  return (
    definitionOf(read.stdout, job) ===
    definitionOf(Buffer.from(content, 'base64').toString('utf8'), job)
  );
};

/**
 * Whether the base a measurement compares with has exactly this tree's inputs for the family (D-399): then the two
 * sides are the same code, and a difference between them is the runner's noise, never a regression, so there is
 * nothing to measure. The base is `BASE_COMMIT` (the commit `api-measurements` measures as main) or the commit in
 * `MATCHED_KEY` (the kept browser measurement a leg is judged against). No base, an unreadable answer, a job whose scripts
 * or definition cannot be worked out, `REUSE=off` or a scheduled run (the weekly one runs everything) is "changed": the
 * measurement runs.
 */
export const measuredBaseIsThis = (
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
  files: typeof filesOfJob = filesOfJob,
): string => {
  const family = environment['PROOF_FAMILY'] ?? '';
  if (!isFamily(family))
    throw new Error(
      `PROOF_FAMILY must be one of ${Object.keys(FAMILIES).join(', ')}, got "${family}"`,
    );
  const base =
    environment['BASE_COMMIT'] ??
    /([0-9a-f]{40})$/.exec(environment['MATCHED_KEY'] ?? '')?.[1] ??
    '';
  let same = false;
  if (environment['REUSE'] !== 'off' && environment['EVENT'] !== 'schedule' && base !== '') {
    try {
      const index = spawn(['git', 'ls-files', '--stage', '-z']);
      if (index.exitCode !== 0) throw new Error(`git ls-files failed: ${index.stderr}`);
      const isInput = measuredInputs(family, files);
      const of = (tracked: readonly TrackedFile[]): string =>
        fingerprint({
          files: tracked.filter(({ path }) => isInput(path)),
          family,
          leg: '',
          runner: '',
        });
      const repository = environment['REPOSITORY'] ?? '';
      const [here, there] = [parseIndex(index.stdout), treeOf(repository, base, spawn)];
      same = of(here) === of(there) && sameJob(family, here, there, repository, spawn);
    } catch {
      same = false;
    }
  }
  const line = `unchanged=${String(same)}`;
  const output = environment['GITHUB_OUTPUT'];
  if (output !== undefined && output !== '') appendFileSync(output, `${line}\n`);
  return line;
};

/** What `actions/cache/save` keeps under a proof's key: a file must exist for it to save one, and its content is not read. */
const KEPT = '.proof/proof.txt';

const said = (environment: Readonly<Record<string, string | undefined>>): string =>
  `${environment['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${environment['REPOSITORY'] ?? ''}/actions/runs/${environment['PROOF_RUN'] ?? ''}`;

/**
 * The command as CI runs it: what it prints. Without a flag, the lookup, which also writes the file a proof is kept
 * with under `root`; `--reused` says which run stood for the leg; `--artifact` downloads the proving run's artifact;
 * `--unchanged` says whether a measurement's base has exactly these inputs.
 */
export const cli = (
  argv: readonly string[],
  environment: Readonly<Record<string, string | undefined>>,
  spawn: Run = run,
  root = '.',
): string => {
  if (argv.includes('--reused')) {
    return `Not run again: ${said(environment)} passed this leg on exactly these inputs (D-399).`;
  }
  if (argv.includes('--artifact')) {
    fetchArtifact(environment, spawn);
    return `downloaded ${environment['PROOF_ARTIFACT'] ?? ''} from ${said(environment)}`;
  }
  if (argv.includes('--unchanged')) {
    const line = measuredBaseIsThis(environment, spawn);
    return line === 'unchanged=true'
      ? `${line}\nNot measured: the base has exactly these inputs, so a difference would be noise (D-399).`
      : `${line}\nthe base differs in what this measures, or could not be read: measuring`;
  }
  const lines = main(environment, spawn);
  mkdirSync(join(root, '.proof'), { recursive: true });
  writeFileSync(join(root, KEPT), `${lines}\n`);
  const proven = /^run=(\d+)$/m.exec(lines)?.[1];
  return proven === undefined
    ? `${lines}\nno proof of these inputs: this leg runs, and keeps one if it succeeds`
    : `${lines}\nreused: ${said({ ...environment, PROOF_RUN: proven })} proved this leg on exactly these inputs`;
};

if (import.meta.main) console.log(cli(process.argv, process.env));
