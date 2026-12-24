/**
 * The last look of `budget:browser` (D-497, D-505): the numbers asked about are measured again on this runner, main and the
 * change in turn, against a server of each that stays up (`budget-browser-servers.ts`). Only the tests that write them run, one
 * at a time, so the two sides of a number are measured seconds apart. How often, and what the trials say, is `budget-in-turn.ts`.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  measuringEnvironment,
  SERVED_CONFIG,
  startServers,
  type MeasuringRun,
  type Servers,
} from './budget-browser-servers';
import { inTurn, judgeTrials, type Side, type Taken, type Trial } from './budget-in-turn';

/** A full title as Playwright's `--grep` takes it: whole, so it is not found as the end of a longer one. */
export const grepOf = (title: string): string =>
  ` ${title.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)}$`;

type Spawn = (
  command: string[],
  options: {
    cwd: string;
    env: Record<string, string | undefined>;
    stdout: 'inherit';
    stderr: 'inherit';
    signal?: AbortSignal;
  },
) => { readonly exited: Promise<number> };

export interface TrialOfTest {
  readonly side: Side;
  /** The checkout the test and its server are of. */
  readonly source: string;
  readonly run: MeasuringRun;
  readonly title: string;
}

/**
 * Runs the test of this title, alone on one worker (D-227), and answers the exit code. A checkout that does not have it passes
 * having measured nothing, which the verdict refuses.
 */
export const runTest = async (
  { side, source, run, title }: TrialOfTest,
  stopping?: AbortSignal,
  spawn: Spawn = Bun.spawn,
): Promise<number> =>
  await spawn(
    [
      'bun',
      '--no-env-file',
      // This tree's, whichever side is measured: main's may be from before it ended a run that does not exit (D-499).
      join(import.meta.dir, '../../../web/scripts/e2e-run.ts'),
      `--config=${SERVED_CONFIG}`,
      '--workers=1',
      '--pass-with-no-tests',
      '--grep',
      grepOf(title),
    ],
    {
      cwd: join(source, 'apps/web'),
      env: { ...process.env, ...measuringEnvironment(side, run) },
      stdout: 'inherit',
      stderr: 'inherit',
      ...(stopping === undefined ? {} : { signal: stopping }),
    },
  ).exited;

/** Removes what an earlier trial wrote, so what is read after a trial is never another's. */
export const forget = async (
  folder: string,
  project: string,
  files: readonly string[],
): Promise<void> => {
  for (const file of new Set(files))
    await rm(join(folder, `${file}-${project}.json`), { force: true });
};

/** What the trials are taken with; a test gives its own. */
export interface Bench {
  readonly start: (sources: Readonly<Record<Side, string>>, run: MeasuringRun) => Promise<Servers>;
  readonly runTest: (trial: TrialOfTest) => Promise<number>;
}

/** The real servers and tests, ended when the command is told to stop. */
export const benchOf = (stopping?: AbortSignal): Bench => ({
  start: (sources, run) => startServers(sources, run, stopping),
  runTest: (trial) => runTest(trial, stopping),
});

export interface Asked {
  /** The numbers to judge, each with the full title of the test that writes it. */
  readonly titles: ReadonlyMap<string, string>;
  readonly run: MeasuringRun;
  readonly sources: Readonly<Record<Side, string>>;
  /** Where each side's tests write their numbers, and the names of the files. */
  readonly folders: Readonly<Record<Side, string>>;
  readonly files: readonly string[];
  readonly read: (side: Side) => Promise<Trial>;
  /** Whether no browser ran on this machine yet: each test is then run once a side for nothing, or main’s first pays for it. */
  readonly unused: boolean;
  /** Every trial is written here, for whoever reads a run that failed. */
  readonly trialsFile: string;
}

/** Every number's trials, one test at a time, or why they ended: a test that failed on a side. */
const measureAll = async (
  { titles, run, sources, folders, files, read, unused }: Asked,
  bench: Bench,
): Promise<{ readonly trials: ReadonlyMap<string, Taken>; readonly failed?: string }> => {
  const trials = new Map<string, Taken>();
  let failed: string | undefined;
  for (const title of new Set(titles.values())) {
    const names = [...titles].filter(([, its]) => its === title).map(([name]) => name);
    const measure = async (side: Side): Promise<Trial> => {
      if (failed !== undefined) return {};
      await forget(folders[side], run.project, files);
      const exit = await bench.runTest({ side, source: sources[side], run, title });
      if (exit === 0) return await read(side);
      failed = `measuring ${side} again failed (exit ${String(exit)})`;
      return {};
    };
    if (unused) for (const side of ['main', 'change'] as const) await measure(side);
    for (const [name, taken] of await inTurn(names, measure)) trials.set(name, taken);
    if (failed !== undefined) return { trials, failed };
  }
  return { trials };
};

/**
 * The verdict on these numbers, as the command says it. A server that does not start and a test that fails refuse the change on
 * either side.
 */
export const takeTrials = async (
  asked: Asked,
  bench: Bench,
): Promise<{ readonly lines: readonly string[]; readonly code: number }> => {
  let servers: Servers;
  try {
    servers = await bench.start(asked.sources, asked.run);
  } catch (error) {
    return { lines: [error instanceof Error ? error.message : String(error)], code: 1 };
  }
  try {
    const { trials, failed } = await measureAll(asked, bench);
    await Bun.write(asked.trialsFile, `${JSON.stringify(Object.fromEntries(trials), null, 2)}\n`);
    if (failed !== undefined) return { lines: [failed], code: 1 };
    const { regressed, lines } = judgeTrials(trials);
    const what = 'the middle of the trials, main and the change measured in turn on this runner:';
    return { lines: [what, ...lines], code: regressed ? 1 : 0 };
  } finally {
    await servers.stop();
  }
};
