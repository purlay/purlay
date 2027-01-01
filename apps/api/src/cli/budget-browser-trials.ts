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
import { inTurn, judgeTrials, type Side, type Trial, type Trials } from './budget-in-turn';
import { middleOf } from './budget-latency-verdict';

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
  /** Ends the test when `timeIsUp`. */
  readonly runTest: (trial: TrialOfTest, timeIsUp?: AbortSignal) => Promise<number>;
}

/** The real servers and tests, ended when the command is told to stop. */
export const benchOf = (stopping?: AbortSignal): Bench => ({
  start: (sources, run) => startServers(sources, run, stopping),
  runTest: (trial, timeIsUp) =>
    runTest(trial, AbortSignal.any([stopping, timeIsUp].filter((signal) => signal !== undefined))),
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
  /** What the change measured on this machine before the trials, and what each of main's kept runs did on its own. */
  readonly first?: Trial;
  readonly kept?: readonly Trial[] | null;
  /** When the job has no time for more: the verdict is then given on the rounds there are (D-537). */
  readonly timeIsUp?: AbortSignal | undefined;
  /**
   * Whether main is the commit of about a week before (the weekly run, D-564). It may not measure what is new or renamed
   * since, or fail at it: those numbers are said not compared, and only a run that compared none of them is refused for it.
   */
  readonly weekOld?: boolean;
}

const isUp = (time: AbortSignal | undefined): boolean => time?.aborted === true;

const NOTHING_COMPARED =
  'nothing was compared with the week before: this is not a slowdown, and not a pass either (D-564)';

/**
 * Every number's trials, one test at a time, and why they ended early if they did: a test that failed on a side. On a week-old
 * main such a test does not end them; its numbers are not there, and `older` says so.
 */
const measureAll = async (
  { titles, run, sources, folders, files, read, unused, first, timeIsUp, weekOld }: Asked,
  bench: Bench,
): Promise<{
  readonly trials: Trials;
  readonly failed?: string;
  readonly older: readonly string[];
}> => {
  let failed: string | undefined;
  const older = new Set<string>();
  const measure = async (side: Side, title: string): Promise<Trial | undefined> => {
    if (failed !== undefined || isUp(timeIsUp)) return undefined;
    await forget(folders[side], run.project, files);
    const exit = await bench.runTest({ side, source: sources[side], run, title }, timeIsUp);
    if (exit === 0) return await read(side);
    // A test the time ended has not failed: its round is not there.
    if (isUp(timeIsUp)) return undefined;
    const why = `measuring ${side} again failed (exit ${String(exit)})`;
    if (weekOld === true && side === 'main') {
      older.add(why);
      return {};
    }
    failed = why;
    return undefined;
  };
  const asked = [...new Set(titles.values())];
  if (unused)
    for (const title of asked)
      for (const side of ['main', 'change'] as const) await measure(side, title);
  const groups = asked.map((title) =>
    [...titles.keys()].filter((name) => titles.get(name) === title),
  );
  const trials = await inTurn(
    groups,
    (side, [name = '']) => measure(side, titles.get(name) ?? ''),
    Infinity,
    first,
  );
  const said = { trials, older: [...older] };
  return failed === undefined ? said : { ...said, failed };
};

/** Past this many times main's kept runs, main's own code says that the runner is slow. */
const SLOW_RUNNER = 1.5;

/**
 * How many times as slow as in main's kept runs each side is here. Main's own code is the measure of the runner: what slows it
 * as much as the change is the machine. It is said, and decides nothing: every number is judged against main's on this runner.
 */
const runnerSaid = (trials: Trials, kept: Asked['kept']): readonly string[] => {
  const timesKept = (side: Side): readonly number[] =>
    [...trials].flatMap(([name, taken]) => {
      const values = taken[side].filter((value) => value !== null);
      const before = (kept ?? []).flatMap((run) => run[name] ?? []);
      return before.length === 0 || values.length === 0
        ? []
        : [middleOf(values) / middleOf(before)];
    });
  const [main, change] = [timesKept('main'), timesKept('change')];
  if (main.length === 0 || change.length === 0) return [];
  const [runner, its] = [middleOf(main), middleOf(change)];
  const what = runner > SLOW_RUNNER ? 'a slow runner: ' : '';
  return [
    `${what}main’s own code takes ${runner.toFixed(2)} times its kept runs here, the change ${its.toFixed(2)} times (the middle of ${String(main.length)} numbers)`,
  ];
};

/**
 * The verdict on these numbers, as the command says it. A server that does not start and a test that fails refuse the change on
 * either side. `unjudged` says that nothing did but a time that was up too soon to judge a number (D-564).
 */
export const takeTrials = async (
  asked: Asked,
  bench: Bench,
): Promise<{
  readonly lines: readonly string[];
  readonly code: number;
  readonly unjudged?: true;
}> => {
  let servers: Servers;
  try {
    servers = await bench.start(asked.sources, asked.run);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { lines: asked.weekOld === true ? [why, NOTHING_COMPARED] : [why], code: 1 };
  }
  try {
    const { trials, failed, older } = await measureAll(asked, bench);
    await Bun.write(asked.trialsFile, `${JSON.stringify(Object.fromEntries(trials), null, 2)}\n`);
    if (failed !== undefined) return { lines: [failed], code: 1 };
    const { regressed, unjudged, uncompared, lines } = judgeTrials(
      trials,
      Infinity,
      asked.first,
      asked.weekOld,
    );
    const what = 'the middle of the trials, main and the change measured in turn on this runner:';
    const none = uncompared.length > 0 && uncompared.length === trials.size;
    // An annotation, so that a green run shows it without its log being opened.
    const warned =
      uncompared.length === 0
        ? []
        : [
            `::warning title=Not compared with the week before::${uncompared.join('; ')}: the older commit did not measure them`,
          ];
    return {
      lines: [
        ...runnerSaid(trials, asked.kept),
        ...older,
        what,
        ...lines,
        ...warned,
        ...(none ? [NOTHING_COMPARED] : []),
      ],
      code: regressed || unjudged || none ? 1 : 0,
      ...(unjudged && !regressed && !none ? { unjudged } : {}),
    };
  } finally {
    await servers.stop();
  }
};
