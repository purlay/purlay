/**
 * Runs the browser tests, and does not wait for a process that has its result and will not exit (#2504).
 *
 *   bun scripts/e2e-run.ts [Playwright's arguments]
 *
 * A leg whose tests had passed in 23 seconds held the merge queue for 39 minutes, until its job's limit, and the pull request
 * was dropped. Playwright gives itself 30 seconds to exit, but only once its reporters are done, and only while its event loop
 * turns. So the limit is kept here, outside it. Past it, what the process still has open is printed, everything it started is
 * ended, and the result it had written is the run's: green only if every test ran and passed, and then with a warning. One that
 * ends by itself meanwhile has its own exit code.
 * Playwright's UI mode is not watched: it stays open on purpose, and its every run ends like a run of its own.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { ENDED_FILE, type Ended } from './e2e-ended';

/** How long a run may stay in each stage, in milliseconds. */
export type Patience = Readonly<Record<Ended['stage'], number>>;
const PATIENCE: Patience = {
  // Hooks of 30 s, the servers and the browsers are still to be closed.
  tested: 180_000,
  // The report is still to be written.
  ended: 60_000,
  // Only the exit is left. Playwright's own last resort is at 30 s: before it, or what kept the process open is never said.
  reported: 25_000,
};
const LOOK_EVERY_MS = 500;
/** How long Node may take to write its report before it is taken not to answer. */
const REPORT_WITHIN_MS = 5_000;
const UI_MODE = /^--ui(-host|-port)?(=|$)/;

type Say = (line: string) => void;

/** How the command's own process ended. */
interface Exit {
  readonly code: number;
  readonly signal: NodeJS.Signals | null;
}

/** How the looking is done; a test makes it quick, or takes the process list away. */
interface Waits {
  readonly reportWithin: number;
  readonly lookEvery: number;
  readonly processList: string;
}

const readEnded = (file: string): Ended | undefined =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Ended) : undefined;

interface Said {
  readonly stdout: string;
  /** Why there is nothing to read; a program that is not there, or fails, stops nothing. */
  readonly failure: string | undefined;
}

const saidBy = (program: string, args: readonly string[]): Said => {
  const { error, status, signal, stdout } = spawnSync(program, args, {
    encoding: 'utf8',
    timeout: REPORT_WITHIN_MS,
  });
  if (error !== undefined)
    return { stdout: '', failure: `${program} did not run: ${String(error)}` };
  if (status === 0) return { stdout, failure: undefined };
  return { stdout: '', failure: `${program} failed with status ${String(status ?? signal)}` };
};

interface Tree {
  readonly pids: readonly number[];
  readonly lines: readonly string[];
  /** Why only `root` is known. */
  readonly failure: string | undefined;
}

/** What `processList` (`ps`) lists of `root` and everything it started, itself first. */
const treeOf = (root: number, processList: string): Tree => {
  const { stdout, failure } = saidBy(processList, [
    '-Ao',
    'pid=,ppid=,stat=,etime=,wchan=,command=',
  ]);
  const rows = stdout.split('\n').flatMap((line) => {
    const [, pid, parent] = /^\s*(\d+)\s+(\d+)\s/.exec(line) ?? [];
    return pid === undefined ? [] : [{ pid: Number(pid), parent: Number(parent), line }];
  });
  const pids = [root];
  for (const pid of pids)
    for (const row of rows) if (row.parent === pid && !pids.includes(row.pid)) pids.push(row.pid);
  const lines = rows.filter(({ pid }) => pids.includes(pid)).map(({ line }) => line);
  return { pids, lines, failure };
};

interface NodeReport {
  readonly javascriptStack?: { readonly stack?: readonly string[] };
  readonly libuv?: readonly Readonly<Record<string, unknown>>[];
}

/**
 * What Node says keeps it open: the handles its event loop holds and where its script stands. It is asked by a signal that ends
 * a process which does not listen for it, so only one of the run's own is asked: its number, read from a file, may be another's
 * by now.
 */
const nodeSays = async (
  pid: number,
  tree: Tree,
  folder: string,
  { reportWithin, lookEvery }: Waits,
): Promise<readonly string[]> => {
  if (!tree.pids.includes(pid))
    return [
      tree.failure === undefined
        ? `process ${String(pid)}, which the result names, is not among the run's: it is not asked`
        : `whether process ${String(pid)} is this run's could not be seen: it is not asked`,
    ];
  try {
    process.kill(pid, 'SIGUSR2');
  } catch {
    return [`process ${String(pid)} ended before it was asked`];
  }
  const until = performance.now() + reportWithin;
  while (performance.now() < until) {
    await sleep(lookEvery / 5);
    const [name] = existsSync(folder) ? readdirSync(folder) : [];
    if (name === undefined) continue;
    try {
      const report = JSON.parse(readFileSync(join(folder, name), 'utf8')) as NodeReport;
      return [
        ...(report.javascriptStack?.stack ?? []),
        ...(report.libuv ?? [])
          .filter((handle) => handle['is_active'] === true && handle['is_referenced'] === true)
          .map((handle) => JSON.stringify(handle)),
      ];
    } catch {
      // Half written: the next look has it whole.
    }
  }
  return ['Node wrote no report, as when its event loop does not turn'];
};

const diagnose = async (
  root: number,
  ended: Ended,
  reports: string,
  waits: Waits,
  say: Say,
): Promise<void> => {
  const tree = treeOf(root, waits.processList);
  if (tree.failure === undefined) {
    say('what is still running (pid, parent, state, age, waits in, command):');
    for (const line of tree.lines) say(line);
  } else {
    say(`the process list could not be read (${tree.failure})`);
  }
  say('its sockets:');
  const own = tree.pids.map((pid) => `pid=${String(pid)},`);
  const sockets = saidBy('ss', ['-tnpH']);
  if (sockets.failure !== undefined) say(sockets.failure);
  for (const line of sockets.stdout.split('\n'))
    if (own.some((pid) => line.includes(pid))) say(line);
  say('what Node holds open:');
  for (const line of await nodeSays(ended.pid, tree, reports, waits)) say(line);
};

/**
 * On the run's page, where a green leg is looked at. Not `::warning::`: `bun run --filter` puts the package's name before each
 * line, and GitHub reads a command only at the start of one.
 */
const summarize = (file: string | undefined, line: string): void => {
  if (file !== undefined && file !== '') appendFileSync(file, `${line}\n`);
};

const endAll = (root: number, processList: string, say: Say): void => {
  const { pids, failure } = treeOf(root, processList);
  if (failure !== undefined)
    say(`${failure}: only the command's own process is ended, and what it started may stay`);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // It ended by itself between the list and here.
    }
  }
};

/** The result a run that would not exit had written: 0 only if it was whole and every test passed. */
const codeOf = ({ stage, status, notRun }: Ended): number =>
  stage !== 'tested' && status === 'passed' && notRun === 0 ? 0 : 1;

const sayAloud: Say = (line) => {
  process.stderr.write(`${line}\n`);
};

/** Runs `program` to its end, or to the end of its patience, and answers the exit code. */
export const runToItsEnd = async (
  program: string,
  args: readonly string[],
  {
    cwd,
    patience = PATIENCE,
    reportWithin = REPORT_WITHIN_MS,
    lookEvery = LOOK_EVERY_MS,
    processList = 'ps',
    say = sayAloud,
    summary = process.env['GITHUB_STEP_SUMMARY'],
  }: {
    cwd?: string;
    patience?: Patience;
    reportWithin?: number;
    lookEvery?: number;
    processList?: string;
    say?: Say;
    /** The file of the run's page, where there is one. */
    summary?: string | undefined;
  } = {},
): Promise<number> => {
  const folder = mkdtempSync(join(tmpdir(), 'purlay-e2e-'));
  const file = join(folder, 'ended.json');
  const watched = !args.some((arg) => UI_MODE.test(arg));
  const child = spawn(program, args, {
    ...(cwd === undefined ? {} : { cwd }),
    env: { ...process.env, [ENDED_FILE]: watched ? file : undefined },
    stdio: 'inherit',
  });
  const exit = new Promise<Exit>((resolve, reject) => {
    child.once('error', reject);
    // No code: a signal ended it, which is no pass.
    child.once('exit', (code, signal) => {
      resolve({ code: code ?? 1, signal });
    });
  });
  const pass = (signal: NodeJS.Signals): void => {
    child.kill(signal);
  };
  process.on('SIGTERM', pass);
  process.on('SIGINT', pass);
  try {
    let since: { readonly stage: Ended['stage']; readonly at: number } | undefined;
    for (;;) {
      const exited = await Promise.race([exit, sleep(lookEvery)]);
      if (exited !== undefined) return exited.code;
      const ended = readEnded(file);
      if (ended === undefined) continue;
      const { stage } = ended;
      if (since?.stage !== stage) since = { stage, at: performance.now() };
      if (performance.now() - since.at < patience[stage]) continue;

      const seconds = String(Math.round(patience[stage] / 1000));
      const what = `the browser tests did not exit within ${seconds} s of the stage "${stage}" (status ${String(ended.status)}, ${String(ended.notRun)} not run) (#2504)`;
      say(what);
      const waits = { reportWithin, lookEvery, processList };
      if (child.pid !== undefined) await diagnose(child.pid, ended, `${file}.reports`, waits, say);
      // One that ended meanwhile has given its number back.
      const stillThere = child.exitCode === null && child.signalCode === null;
      if (stillThere && child.pid !== undefined) endAll(child.pid, processList, say);
      const own = await exit;
      // Only an end of our making leaves the written result to speak; `stillThere` alone may be of an exit not yet seen.
      const endedHere = stillThere && own.signal === 'SIGKILL';
      const code = endedHere ? codeOf(ended) : own.code;
      let outcome = `it ended by itself while it was being looked at, with code ${String(own.code)}: that is the run's`;
      if (endedHere)
        outcome =
          code === 0
            ? 'every test had run and passed: the run passes, and why it stayed is to be found'
            : 'its result is not that of a whole run that passed: the run fails';
      say(outcome);
      summarize(
        summary,
        `**Warning:** ${what}. ${outcome}; the step's log says what was still open.`,
      );
      return code;
    }
  } finally {
    process.off('SIGTERM', pass);
    process.off('SIGINT', pass);
    rmSync(folder, { recursive: true, force: true });
  }
};

/** `playwright test` with these arguments, run to its end. */
export const runPlaywright = (
  args: readonly string[],
  options?: Parameters<typeof runToItsEnd>[2],
): Promise<number> =>
  runToItsEnd('bun', ['--no-env-file', 'x', 'playwright', 'test', ...args], options);

if (import.meta.main) process.exit(await runPlaywright(process.argv.slice(2)));
