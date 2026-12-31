/**
 * The latency budget's third look (D-477, D-491): main and the change measured afresh and in turn, a trial of each a round,
 * each by its own checkout's command (`--trial`), so that a slow spell of the runner lies on both sides and not on whichever
 * was being measured then. What the trials come to is `budget-latency-verdict.ts`'s to say.
 */
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MODULE_IDS, type ModuleId } from '@purlay/types';
import {
  anotherRound,
  askedOf,
  judgeInTurn,
  MESSAGES_PER_TRIAL,
  READS_PER_TRIAL,
  type Latency,
  type TurnTrial,
} from './budget-latency-verdict';

/** A trial starts an API and times one hot path of each module asked for: past this it is stuck. */
const TRIAL_WITHIN_MS = 4 * 60_000;

/** One trial of these modules in a checkout, against its own database. */
export type TrialOf = (
  checkout: string,
  databaseUrl: string,
  modules: readonly string[],
) => Promise<TurnTrial>;

/** What `--trial` wrote. A checkout whose command has no `--trial` writes something else, and nothing is judged by it. */
export const readTurn = (read: unknown, checkout: string): TurnTrial => {
  const turn: unknown =
    typeof read === 'object' && read !== null ? Reflect.get(read, 'turn') : null;
  if (typeof turn !== 'object' || turn === null) {
    throw new Error(`${checkout} wrote no trial: its budget:latency has no --trial`);
  }
  return turn as TurnTrial;
};

export const spawnTrial: TrialOf = async (checkout, databaseUrl, modules) => {
  const record = join(tmpdir(), `latency-turn-${crypto.randomUUID()}.json`);
  const trial = Bun.spawn(
    [
      'bun',
      '--no-env-file',
      'run',
      'budget:latency',
      '--',
      '--trial',
      modules.join(','),
      '--record',
      record,
    ],
    {
      cwd: checkout,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdout: 'inherit',
      stderr: 'inherit',
      timeout: TRIAL_WITHIN_MS,
    },
  );
  if ((await trial.exited) !== 0) throw new Error(`a trial in ${checkout} failed`);
  const written: unknown = await Bun.file(record).json();
  await Bun.file(record).delete();
  return readTurn(written, checkout);
};

export interface Turns {
  /** The change's record: the numbers that regressed on both looks. Every trial is kept beside it. */
  readonly recordFile: string;
  readonly main: { readonly checkout: string; readonly databaseUrl: string };
  readonly change: { readonly checkout: string; readonly databaseUrl: string };
}

/** Takes the rounds and judges them; a trial that fails ends the look, which then has passed nothing. */
export const inTurn = async (
  { recordFile, main, change }: Turns,
  trialOf: TrialOf = spawnTrial,
  now: () => number = () => performance.now(),
): Promise<{ readonly lines: readonly string[]; readonly code: number }> => {
  const names = askedOf(await Bun.file(recordFile).json(), recordFile);
  const modules = [...new Set(names.map((name) => name.slice(0, name.indexOf('/'))))];
  const trials: { readonly main: TurnTrial[]; readonly change: TurnTrial[] } = {
    main: [],
    change: [],
  };
  const began = now();
  for (let done = 0; anotherRound(done, now() - began); done += 1) {
    trials.main.push(await trialOf(main.checkout, main.databaseUrl, modules));
    trials.change.push(await trialOf(change.checkout, change.databaseUrl, modules));
  }
  await Bun.write(
    join(dirname(recordFile), 'latency-turns.json'),
    `${JSON.stringify(trials, null, 2)}\n`,
  );
  const verdict = judgeInTurn(names, trials.main, trials.change);
  const rounds = trials.main.map(
    (trial, index) =>
      `round ${String(index + 1)}: main ${JSON.stringify(trial)}, change ${JSON.stringify(trials.change[index])}`,
  );
  return { lines: [...verdict.lines, ...rounds], code: verdict.code };
};

/** How the harness times a trial: chat's send, and another module's hot path with the others busy. */
export interface Timing {
  readonly measure: (count: number, projectsBusy: boolean) => Promise<Latency>;
  readonly measureLoadedPath: (
    subject: ModuleId,
    count: number,
  ) => Promise<{ readonly p95: Readonly<Record<string, number>> }>;
}

/**
 * One trial of each of these modules' numbers, as the first two looks time them: chat's send with nobody busy, any other's
 * hot path with the others busy. What the third look takes in turn from both sides.
 */
export const oneTrial = async (
  modules: readonly string[],
  { measure, measureLoadedPath }: Timing,
): Promise<TurnTrial> => {
  const turn: Record<string, number> = {};
  for (const asked of modules) {
    const id = MODULE_IDS.find((known) => known === asked);
    if (id === undefined) throw new Error(`no module ${asked} to try`);
    if (id === 'chat') {
      const latency = await measure(MESSAGES_PER_TRIAL, false);
      turn['chat/ack'] = latency.ackP95Ms;
      turn['chat/fanOut'] = latency.fanOutP95Ms;
    } else {
      const { p95 } = await measureLoadedPath(id, READS_PER_TRIAL);
      for (const [metric, value] of Object.entries(p95)) turn[`${id}/${metric}`] = value;
    }
  }
  return turn;
};

/**
 * The command's `--trial` and `--main-source`: a trial written for the other side to read, or the turns taken and judged.
 * Nothing where neither was asked.
 */
export const thirdLook = async (
  asked: {
    readonly mainSource: string | undefined;
    readonly trial: string | undefined;
    readonly recordFile: string | undefined;
  },
  {
    turns,
    environment,
    ...timing
  }: Timing & {
    readonly turns: typeof inTurn;
    readonly environment: Readonly<Record<string, string | undefined>>;
  },
): Promise<{ readonly lines: readonly string[]; readonly code: number } | undefined> => {
  const { mainSource, trial, recordFile } = asked;
  if (mainSource === undefined && trial === undefined) return undefined;
  if (recordFile === undefined) throw new Error('--main-source and --trial need --record');
  if (trial !== undefined) {
    await Bun.write(recordFile, JSON.stringify({ turn: await oneTrial(trial.split(','), timing) }));
    return { lines: [], code: 0 };
  }
  const { DATABASE_URL: ours, MAIN_DATABASE_URL: theirs } = environment;
  if (mainSource === undefined || ours === undefined || theirs === undefined) {
    throw new Error('--main-source needs DATABASE_URL and MAIN_DATABASE_URL');
  }
  return await turns({
    recordFile,
    main: { checkout: mainSource, databaseUrl: theirs },
    change: { checkout: '.', databaseUrl: ours },
  });
};
