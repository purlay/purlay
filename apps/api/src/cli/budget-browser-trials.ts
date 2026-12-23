/**
 * The last look of `budget:browser` (D-497): the numbers that jumped past main's kept ones are measured again on this runner,
 * main and the change in turn, and each side is the middle of its trials, as `budget:latency` judges its own last look (D-491).
 *
 * Only the tests that write those numbers run, so a trial costs less than the whole shard. One trial against one failed
 * unchanged code: on one machine the same code ran up to a fifth apart from one trial to the next.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { jumpedOnOneMachine } from './budget-browser-machine';
import { middleOf } from './budget-latency-verdict';

/** How many times each side is measured, unless two trials have already settled every number. */
const ROUNDS = 3;
/**
 * How many times main's number, both measured in turn on one machine, is a regression. In a model drawn from the runners
 * main was measured on (2026-12-19 to 2026-12-23), the middle of three trials of unchanged code is past it in 0.2% of numbers.
 */
const FACTOR = 1.25;

const isSlower = (value: number, before: number): boolean =>
  jumpedOnOneMachine(value, before, FACTOR);

type Side = 'main' | 'change';
/** What one trial measured, by the number's name. */
export type Trial = Readonly<Record<string, number>>;
/** One number's trials on each side, in the order they were taken; `null` is a trial that did not measure it. */
type Taken = Readonly<Record<Side, readonly (number | null)[]>>;
export type Trials = ReadonlyMap<string, Taken>;

const NOT_YET: Taken = { main: [], change: [] };

const measuredIn = (trials: readonly (number | null)[]): readonly number[] =>
  trials.filter((value) => value !== null);

/**
 * Whether another trial could still change a number's verdict. The middle of three lies between any two of them, so when
 * both ends of the first two give one verdict, a third would give it too. A side that did not measure it is settled: failed.
 */
const isOpen = ({ main, change }: Taken): boolean => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  if (before.length < main.length || value.length < change.length) return false;
  if (value.length < ROUNDS - 1) return true;
  if (value.length === ROUNDS) return false;
  const canPass = !isSlower(Math.min(...value), Math.max(...before));
  const canFail = isSlower(Math.max(...value), Math.min(...before));
  return canPass && canFail;
};

/** Measures main and the change in turn, each time only the numbers a trial can still decide, up to `ROUNDS` times. */
export const inTurn = async (
  names: readonly string[],
  measure: (side: Side, names: readonly string[]) => Promise<Trial>,
): Promise<Trials> => {
  const trials = new Map<string, Taken>(names.map((name) => [name, NOT_YET]));
  for (;;) {
    const open = [...trials].filter(([, taken]) => isOpen(taken));
    if (open.length === 0) return trials;
    const asked = open.map(([name]) => name);
    const main = await measure('main', asked);
    const change = await measure('change', asked);
    for (const [name, taken] of open) {
      trials.set(name, {
        main: [...taken.main, main[name] ?? null],
        change: [...taken.change, change[name] ?? null],
      });
    }
  }
};

const listed = (values: readonly number[]): string =>
  values.map((value) => value.toFixed(1)).join(', ');

const verdictOn = (
  name: string,
  { main, change }: Taken,
): { readonly worse: boolean; readonly line: string } => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  if (value.length < change.length)
    return { worse: true, line: `${name}: not measured again in every trial — REGRESSED` };
  if (before.length < main.length)
    return { worse: true, line: `${name}: main did not measure it here — REGRESSED` };
  const [now, was] = [middleOf(value), middleOf(before)];
  const worse = isSlower(now, was);
  return {
    worse,
    line: `${name}: ${now.toFixed(1)} ms (${listed(value)}), main ${was.toFixed(1)} ms (${listed(before)})${worse ? ' — REGRESSED' : ''}`,
  };
};

/** Each number, the middle of the change's trials against the middle of main's. No number at all is a failure too. */
export const judgeTrials = (
  trials: Trials,
): { readonly regressed: boolean; readonly lines: readonly string[] } => {
  const verdicts = [...trials].map(([name, taken]) => verdictOn(name, taken));
  return {
    regressed: verdicts.length === 0 || verdicts.some(({ worse }) => worse),
    lines: verdicts.map(({ line }) => line),
  };
};

/** Full titles as Playwright's `--grep` takes them: each whole, so none is found as the end of a longer one. */
export const grepOf = (titles: readonly string[]): string =>
  titles.map((title) => ` ${title.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)}$`).join('|');

type Spawn = (
  command: string[],
  options: {
    cwd: string;
    env: Record<string, string | undefined>;
    stdout: 'inherit';
    stderr: 'inherit';
  },
) => { readonly exited: Promise<number> };

/**
 * Runs the tests of these titles in the checkout at `source`, alone on one worker (D-227), and answers the exit code. A
 * checkout that has none of them passes having measured nothing, which the verdict refuses.
 */
export const runTests = async (
  source: string,
  run: { readonly project: string; readonly shard: number | undefined },
  titles: readonly string[],
  spawn: Spawn = Bun.spawn,
): Promise<number> =>
  await spawn(
    [
      'bun',
      '--no-env-file',
      // This tree's, whichever side is measured: main's may be from before it ended a run that does not exit (D-499).
      join(import.meta.dir, '../../../web/scripts/e2e-run.ts'),
      '--workers=1',
      '--pass-with-no-tests',
      '--grep',
      grepOf(titles),
    ],
    {
      cwd: join(source, 'apps/web'),
      env: {
        ...process.env,
        PURLAY_E2E_PROJECT: run.project,
        PURLAY_E2E_PERFORMANCE: 'only',
        PURLAY_E2E_MEASURING_SHARD: run.shard === undefined ? undefined : String(run.shard),
      },
      stdout: 'inherit',
      stderr: 'inherit',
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
