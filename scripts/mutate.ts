/**
 * Mutation testing, by hand-picked mutations (`CONTRIBUTING.md` §5).
 *
 * Coverage says a line ran, not that anything would notice if it were wrong. A
 * mutation is a small, deliberate wrongness — a guard removed, a limit raised, a
 * call moved — and a test that does not fail on it is not testing that behaviour.
 * The list lives in `scripts/mutations/`; each entry names the test files that
 * must catch it.
 *
 * **Never the working tree.** The repository is copied once into a temporary
 * directory (everything but `.git` and `node_modules`; the root `node_modules` is
 * linked, the workspaces' own are copied because their links to `packages/*` must
 * point at the *copy*), each mutation is applied there, the tests are run, and the
 * file is restored. A crash leaves the working tree exactly as it was.
 *
 * **A mutation that no longer applies is a failure, not a skip.** `find` must occur
 * exactly once; code that moved or was reworded makes the entry stale, and a stale
 * entry that passed silently would report a mutation it never made as caught.
 * Likewise a test file must pass unmutated first, or its failing would prove
 * nothing: the entries of one that does not are `untried`, and the others go on.
 */
import {
  closeSync,
  cpSync,
  existsSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Mutation {
  readonly id: string;
  /** What is wrong with the mutated code, and who would be hurt. */
  readonly why: string;
  readonly file: string;
  /** Occurs exactly once in `file`. */
  readonly find: string;
  readonly replace: string;
  /** Test files (or directories) that must fail on it. */
  readonly tests: readonly string[];
  /** Set only for a mutation that cannot change behaviour; says why. Not counted as a survivor. */
  readonly equivalent?: string;
}

/**
 * `timed-out`: the run was stopped at its limit, so no test was seen failing. It is neither caught (a slow file would
 * then "catch" every mutation pointed at it) nor survived (the mutant may well be noticed, given the time): it fails the
 * run. The fix is a faster, focused test file for the entry, or, for a mutation that hangs its tests, a test that bounds
 * its own wait or a mutation that does not hang.
 *
 * `out-of-memory`: the run was stopped for the memory it took, and no test was seen failing either. Not stopped, it takes the
 * whole machine down and every entry after it goes untried (#1662). The fix is the assertion that prints a page or a world.
 *
 * `untried`: a test file of the entry does not pass without the mutation, so its failing would say nothing. The mutation
 * was not applied, nobody has seen it caught, and it fails the run.
 */
export const OUTCOMES = [
  'caught',
  'survived',
  'timed-out',
  'out-of-memory',
  'stale',
  'equivalent',
  'untried',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface Verdict {
  readonly id: string;
  readonly outcome: Outcome;
  readonly detail: string;
}

export interface Options {
  readonly root: string;
  readonly mutations: readonly Mutation[];
  /** The test command; the mutation's test files are appended. Left out, it is `bun test`, stopped where `endsAtFirstFall`. */
  readonly command?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Longest one mutation's run may take; a run stopped there is `timed-out`. A hang a test notices is its own timeout's failure. */
  readonly timeoutMs?: number;
  /** Longest one test file, or directory of them, may take unmutated. */
  readonly baselineTimeoutMs?: number;
  /** A removed guard may flood stderr; stop that child before buffering unbounded output. */
  readonly outputMaxBytes?: number;
  /** The most memory one child may hold; one over it is stopped, before the machine is. */
  readonly memoryMaxBytes?: number;
  /** Identifies the mutation before its child starts, including a child that hangs or floods output. */
  readonly onStart?: (id: string) => void;
  /** Each verdict as it falls, so that a run that is lost with its machine leaves what it had found. */
  readonly onVerdict?: (verdict: Verdict) => void;
  /** A test file that does not pass unmutated, why, and the end of what it wrote. */
  readonly onFall?: (path: string, why: string, output: string) => void;
}

/**
 * What is not copied, at the top of the repository. A person's own tooling lives in directories no clone has
 * (`scripts/check-docs.py` names the same ones) and can be gigabytes: an agent's worktrees are whole copies of
 * the repository, and copying eleven gigabytes took minutes, in which the tree being copied had moved on.
 * The files git ignores (`.env.test`) are copied, since the tests read them.
 */
const NOT_COPIED = new Set([
  '.git',
  'node_modules',
  '.tsbuild',
  '.agents',
  '.claude',
  '.superpowers',
  '.superdesign',
  '.swarm',
]);

/** Makes `copy` a copy of the repository that mutations may be written to. */
const copyTree = (root: string, copy: string): void => {
  cpSync(root, copy, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => !NOT_COPIED.has(source.slice(root.length + 1)),
  });
  const modules = join(root, 'node_modules');
  if (existsSync(modules)) symlinkSync(modules, join(copy, 'node_modules'));
};

/** The file's text with the one occurrence replaced, or `undefined` when it is not exactly one. */
export const mutate = (text: string, mutation: Mutation): string | undefined => {
  const first = text.indexOf(mutation.find);
  if (!text.includes(mutation.find) || text.lastIndexOf(mutation.find) !== first) return undefined;
  return text.slice(0, first) + mutation.replace + text.slice(first + mutation.find.length);
};

/** How a run ended: its tests passed, one failed (or its output was cut off), or it was stopped at its limit of time or memory. */
type RunEnd = 'passed' | 'failed' | 'timed-out' | 'out-of-memory';

interface Limits {
  readonly timeoutMs: number;
  readonly outputMaxBytes: number;
  readonly memoryMaxBytes: number;
}

const GIB = 1024 ** 3;

/** How often a run is held against its limits. A failure that prints a page takes about 1 GB a second. */
const LOOK_EVERY_MS = 250;

/** What the process holds in memory now; 0 when it has just ended. */
const residentBytes = (pid: number): number =>
  Number(Bun.spawnSync(['ps', '-o', 'rss=', '-p', String(pid)]).stdout.toString()) * 1024;

const seconds = (ms: number): string => `${String(ms / 1000)} s`;
const gigabytes = (bytes: number): string => `${String(Number((bytes / GIB).toFixed(1)))} GB`;

/** How much of a fallen test file's output is handed on: a failure of Testing Library's prints the page before it is named. */
const FALL_OUTPUT_CHARS = 20_000;

/** All that is in an open file, wherever whoever writes to it has got to. */
const readWhole = (file: number): string => {
  const bytes = Buffer.alloc(fstatSync(file).size);
  readSync(file, bytes, 0, bytes.length, 0);
  return bytes.toString();
};

/** Ends a child and everything it started, which share its process group. */
const endGroup = (leader: number): void => {
  try {
    process.kill(-leader, 'SIGKILL');
  } catch (error) {
    // Nothing is left of it; macOS says EPERM where only the dead, not yet collected, are.
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'ESRCH' && code !== 'EPERM') throw error;
  }
};

/** The signals that ask the runner to stop. Its children, in groups of their own, are not told by the terminal. */
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** Has `tidy` run should the runner be told to stop, and then lets the signal end it; returns how to call that off. */
const onStop = (tidy: () => void): (() => void) => {
  const off = (): void => {
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  };
  const stop = (signal: NodeJS.Signals): void => {
    tidy();
    off();
    process.kill(process.pid, signal);
  };
  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  return off;
};

const run = async (
  copy: string,
  command: readonly string[],
  env: Options['env'],
  { timeoutMs, outputMaxBytes, memoryMaxBytes }: Limits,
  groups: Set<number>,
): Promise<{ end: RunEnd; output: string }> => {
  // Into a file beside the copy: a pipe is held open by whatever a stopped child leaves behind.
  const outputPath = `${copy}.output`;
  const written = openSync(outputPath, 'w+');
  try {
    const deadline = performance.now() + timeoutMs;
    const child = Bun.spawn([...command], {
      cwd: copy,
      env: { ...Bun.env, ...env },
      stdio: ['ignore', written, written],
      detached: true,
    });
    groups.add(child.pid);
    const overLimit = (): RunEnd | undefined => {
      if (performance.now() > deadline) return 'timed-out';
      if (fstatSync(written).size > outputMaxBytes) return 'failed';
      return residentBytes(child.pid) > memoryMaxBytes ? 'out-of-memory' : undefined;
    };
    const ended = child.exited.then(() => true);
    let stopped: RunEnd | undefined;
    while (!(await Promise.race([ended, Bun.sleep(LOOK_EVERY_MS).then(() => false)]))) {
      stopped = overLimit();
      if (stopped === undefined) continue;
      endGroup(child.pid);
      await child.exited;
      break;
    }
    // Whatever a run that ended by itself left behind.
    endGroup(child.pid);
    groups.delete(child.pid);
    const output = readWhole(written);
    if (stopped !== undefined) return { end: stopped, output };
    // Killed, and not from here: the kernel, short of memory.
    if (child.signalCode === 'SIGKILL') return { end: 'out-of-memory', output };
    const passed = child.exitCode === 0 && fstatSync(written).size <= outputMaxBytes;
    return { end: passed ? 'passed' : 'failed', output };
  } finally {
    closeSync(written);
    rmSync(outputPath, { force: true });
  }
};

const BUN_TEST = ['bun', '--no-env-file', '--env-file=.env.test', 'test', '--isolate'];

/**
 * Whether these tests may be stopped at the first that fails, which is all that `caught` means (#2966). Bun's `--bail` ends
 * the process there, before any `afterAll`: an integration test's database is dropped by nothing else, and the weekly run
 * would leave hundreds, so one runs to its end. So does a directory, whose files are not known here.
 */
export const endsAtFirstFall = (tests: readonly string[]): boolean =>
  tests.every((path) => /\.test\.tsx?$/.test(path) && !path.includes('.integration.'));

export const runMutations = async (options: Options): Promise<Verdict[]> => {
  const command = options.command ?? BUN_TEST;
  const commandFor = (tests: readonly string[]): readonly string[] =>
    options.command === undefined && endsAtFirstFall(tests) ? [...command, '--bail'] : command;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const baselineTimeoutMs = options.baselineTimeoutMs ?? 900_000;
  // The full local suite produced 3.7 MB; 64 MiB leaves room for over ten times that output.
  const outputMaxBytes = options.outputMaxBytes ?? 64 * 1024 * 1024;
  // GitHub's machine has 16 GB, for the databases and the runner too; no test file takes 1 GB unmutated.
  const memoryMaxBytes = options.memoryMaxBytes ?? 8 * GIB;
  const limits: Limits = { timeoutMs, outputMaxBytes, memoryMaxBytes };
  const root = resolve(options.root);
  const copy = mkdtempSync(join(tmpdir(), 'purlay-mutate-'));
  const groups = new Set<number>();
  const removeCopy = (): void => {
    // A child just ended may still be writing into it.
    rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
    rmSync(`${copy}.output`, { force: true });
  };
  const offStop = onStop(() => {
    for (const leader of groups) endGroup(leader);
    removeCopy();
  });
  try {
    copyTree(root, copy);
    // Each path in a run of its own, as the mutations run them: which one fell is then the run's own answer, and not read
    // out of the test runner's words. One that fell once is not asked again, for a test that falls now and then would
    // "catch" its mutations the same way.
    const fallen = new Map<string, string>();
    for (const path of new Set(options.mutations.flatMap((m) => m.tests))) {
      const baseline = await run(
        copy,
        [...command, path],
        options.env,
        {
          ...limits,
          timeoutMs: baselineTimeoutMs,
        },
        groups,
      );
      if (baseline.end === 'passed') continue;
      const why = {
        failed: `${path} fails before any mutation`,
        'timed-out': `${path} ran past the ${seconds(baselineTimeoutMs)} limit before any mutation`,
        'out-of-memory': `${path} took over ${gigabytes(memoryMaxBytes)} of memory before any mutation`,
      }[baseline.end];
      fallen.set(path, why);
      options.onFall?.(path, why, baseline.output.slice(-FALL_OUTPUT_CHARS));
    }

    const judge = async (mutation: Mutation): Promise<Verdict> => {
      const path = join(copy, mutation.file);
      const original = readFileSync(path, 'utf8');
      const mutated = mutate(original, mutation);
      if (mutated === undefined) {
        return {
          id: mutation.id,
          outcome: 'stale',
          detail: `\`find\` does not occur exactly once in ${mutation.file}`,
        };
      }
      const why = mutation.tests.flatMap((test) => fallen.get(test) ?? []);
      if (why.length > 0) return { id: mutation.id, outcome: 'untried', detail: why.join('; ') };
      writeFileSync(path, mutated);
      try {
        options.onStart?.(mutation.id);
        const result = await run(
          copy,
          [...commandFor(mutation.tests), ...mutation.tests],
          options.env,
          limits,
          groups,
        );
        if (result.end === 'timed-out') {
          return {
            id: mutation.id,
            outcome: 'timed-out',
            detail: `stopped at the ${seconds(timeoutMs)} limit before its tests finished, so no test was seen failing: its test files are slower than that, or the mutation hangs them`,
          };
        }
        if (result.end === 'out-of-memory') {
          return {
            id: mutation.id,
            outcome: 'out-of-memory',
            detail: `stopped at ${gigabytes(memoryMaxBytes)} of memory before its tests finished, so no test was seen failing: an assertion prints a page or a world when it fails, or the mutation fills the memory`,
          };
        }
        if (result.end === 'failed')
          return { id: mutation.id, outcome: 'caught', detail: 'a test failed' };
        return mutation.equivalent === undefined
          ? { id: mutation.id, outcome: 'survived', detail: 'every test still passed' }
          : { id: mutation.id, outcome: 'equivalent', detail: mutation.equivalent };
      } finally {
        writeFileSync(path, original);
      }
    };
    const verdicts: Verdict[] = [];
    for (const mutation of options.mutations) {
      const verdict = await judge(mutation);
      options.onVerdict?.(verdict);
      verdicts.push(verdict);
    }
    return verdicts;
  } finally {
    offStop();
    removeCopy();
  }
};

/** Whether the verdicts are acceptable: every entry was tried, and caught or declared equivalent. */
export const acceptable = (verdicts: readonly Pick<Verdict, 'outcome'>[]): boolean =>
  verdicts.every((v) => v.outcome === 'caught' || v.outcome === 'equivalent');

/** One verdict as the run writes it, and as the weekly report reads it (`mutation-report-run.ts`). */
export const verdictLine = (v: Verdict): string =>
  `${v.outcome.padEnd(10)} ${v.id}${v.outcome === 'caught' ? '' : ` — ${v.detail}`}`;

export const report = (verdicts: readonly Verdict[]): string => {
  const count = (outcome: Outcome): number => verdicts.filter((v) => v.outcome === outcome).length;
  const lines = verdicts.map(verdictLine);
  lines.push(
    '',
    `${String(verdicts.length)} mutations: ${String(count('caught'))} caught, ${String(count('survived'))} survived, ` +
      `${String(count('timed-out'))} timed out, ${String(count('stale'))} stale, ${String(count('equivalent'))} equivalent, ` +
      `${String(count('out-of-memory'))} out of memory, ${String(count('untried'))} untried`,
  );
  return lines.join('\n');
};
