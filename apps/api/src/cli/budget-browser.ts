/**
 * The browser budgets on a shared runner (`PRD.md` §5, D-49): cold load, keystroke to paint and the
 * channel switch, each as the middle of its run, as the browser tests measured them (`apps/web/e2e/performance.e2e.ts` writes each
 * to `test-results/performance/<measure>-<project>.json`), and the projects' 5 000-item project
 * (`apps/web/e2e/projects-performance.e2e.ts`, D-369).
 *
 *   bun run budget:browser -- --project <name> [--shard <1|2|3>] [--from <folder>] [--keep <file>] [--week] [--needs-main | --main-source <checkout> [--until <seconds since 1970>] [--judged-later] | --promote] [--server-only]
 *
 * **It blocks on a regression, never on the line**, by the same rule as `budget:latency`: on a hosted
 * runner the channel switch measured 120–170 ms where a laptop measures 33 ms, and moves by tens of
 * percent between identical runs. The line itself is held where it means something — the browser
 * tests assert it on a developer's machine. Here a number fails when it jumped past the slowest of main's last few runs (`historyOf`), and
 * a number main measured that this run did not is a failure too: a measurement that quietly stopped
 * is not a pass. A run that measured nothing at all is refused.
 *
 * **The machine is taken out first** (D-473): most of what a number swings between runs is the machine's speed, which all of a
 * run's numbers share, so it is read from them and divided out of the run and of main's (`budget-browser-machine.ts`).
 *
 * **What jumped is judged against main on the same runner** (D-497, before it D-227 and D-443). A run can be slow for its
 * machine or for a bad minute, and neither is a change. So a run whose numbers jumped asks for main's code (`--needs-main`),
 * and the verdict (`--main-source <checkout>`) measures the tests behind those numbers again, main and the change in turn, by
 * the rule of every time that has main's beside it (`budget-in-turn.ts`, D-505): a slow machine slows main as much, a slower
 * change is slower than main wherever it runs. A trial that fails, or a number either side did not measure, is a failure and
 * never a pass, and a run cleared by main is never kept, so the history stays what normal runners measure.
 *
 * **The weekly run looks for the week's slowdowns (`--week`, D-564)**: main there is the commit the last weekly run measured, and
 * every judged number goes to the trials, jumped or not, as main's history holds what the days between let in. A number that
 * commit does not measure is not compared, which is said; a run that compares none fails.
 *
 * **Rounds too few to judge by are neither** (D-564): a number the time was up for (`--until`) is NOT JUDGED and fails too, but
 * not where the same content is measured again before it can reach main. There `--judged-later` passes it and says so
 * (`unjudged=true`).
 *
 * **Where only the server's code changed (`--server-only`, D-505)**, the client is main's and only a number that waits for the
 * server can have moved. There is no first look then: one number does not tell a slow machine from a slow change, so those are
 * measured against main at once, and a leg that has none measures nothing.
 *
 * **Main does not measure again a commit the merge queue measured** (D-472): `--promote` takes the queue's numbers into
 * main's history as main's own would be, after whatever main has kept since. It is no verdict, the queue gave that: numbers
 * past the limit of the history by now are left out of it and fail nothing. It says which (`kept`), so that a commit whose
 * numbers were left out does not become the one the next regression on main is measured against.
 */
import { join } from 'node:path';
import { dig, readJson, testOf } from './budget-browser-files';
import { type Clock, jumpedOnOneMachine, machineOf, type Machine } from './budget-browser-machine';
import { MEASURES, SHARDS, type Shard } from './budget-browser-measures';
import { benchOf, takeTrials, type Bench } from './budget-browser-trials';
import { optionOf } from './command-option';
import { jumped, REGRESSION_FACTOR } from './budget-latency-verdict';
import { handOver } from './pipeline-answer';
import { timeIsUpAt } from './budget-browser-time';
import { systemClock } from '../platform/clock';
import { stopSignal } from './stop-signal';

/** The measures a shard owns; with none named, all of them. */
const ownedBy = (shard: Shard | undefined): typeof MEASURES =>
  shard === undefined ? MEASURES : MEASURES.filter((measure) => measure.shard === shard);

export type Measured = Readonly<Record<string, number>>;

const FROM = 'apps/web/test-results/performance';

/**
 * What one project measured, by name; a measure it did not take is absent, not zero. A file without a number it should hold is
 * refused, unless the files are main's (`olderBuild`): main's build predates a statistic a change adds to a file it already
 * writes (the List's grouped scroll, D-445), so main's number for it is absent, and judged as main not measuring it.
 */
export const measured = async (
  folder: string,
  project: string,
  shard?: Shard,
  olderBuild = false,
): Promise<Measured> => {
  const found: Record<string, number> = {};
  for (const measure of ownedBy(shard)) {
    const file = `${measure.file}-${project}.json`;
    const content = await readJson(join(folder, file));
    if (content === undefined) continue;
    const value = dig(content, measure.at);
    if (value === undefined && olderBuild) continue;
    if (typeof value !== 'number') throw new Error(`${file} has no ${measure.at.join('.')}`);
    // Nothing takes no time. Kept, it would make the machine of every later run look wrong (D-473).
    if (value <= 0) throw new Error(`${file} has ${String(value)} for ${measure.at.join('.')}`);
    found[measure.name] = value;
  }
  return found;
};

/**
 * What a run is judged against: the last few runs that passed, oldest first. One run says what a runner
 * did that day, not what is normal — on a hosted runner the channel switch measured 58 ms in one run of
 * main and 107 in the next, identical — so a single lucky run kept as the baseline failed every change
 * after it (D-49, amended). The slowest of the history is the line: the same code measured 58, 72 and 124 ms on
 * one kind of runner, so the spread is the envelope and a regression is a jump out of it. While there are fewer
 * than `STEADY_FROM` runs to see a spread in, the factor is wider.
 */
export const HISTORY_LENGTH = 5;
const STEADY_FROM = 3;
const STEADY_FACTOR = REGRESSION_FACTOR;
/**
 * The factor once the machine is taken out of both sides. Past it nothing has failed yet: main is measured beside the change
 * and judges (D-497), so this look may be suspicious of more than it could fail by itself.
 */
const SUSPICIOUS_FACTOR = 1.2;
const UNSTEADY_FACTOR = 2;
/** A run slower than this in all its numbers is not put down to the machine: a change can slow everything. */
const SLOWEST_MACHINE = 1.5;
/** So many numbers past the slowest main measured are not put down to it either. */
const TOO_MANY_FOR_THE_MACHINE = 2;

const slowest = (values: readonly number[]): number => Math.max(...values);

/** The kept file: `{ history: [...] }`, or what it was before — one run, flat — read as a history of one. */
export const historyOf = (kept: unknown): readonly Measured[] => {
  if (typeof kept !== 'object' || kept === null) return [];
  const found = (kept as { readonly history?: unknown }).history;
  return Array.isArray(found) ? (found as Measured[]) : [kept as Measured];
};

/** A number judged against the history: past the line as measured, and past it with the machines taken out of both. */
interface Judged {
  readonly plain: boolean;
  readonly alone: { readonly past: boolean; readonly value: number; readonly before: number };
}

/** What a line says of a number past the limit when the number as measured does not show it. */
const whyBeyond = (judged: Judged | undefined): string => {
  if (judged === undefined || judged.plain) return '';
  const { past, value, before } = judged.alone;
  return past
    ? `; with the machine taken out ${value.toFixed(1)} ms, was ${before.toFixed(1)} ms`
    : '; every number is slower than a machine makes them';
};

/** Where the browser tests write a time that ends at a frame. */
const ENDS_AT_A_FRAME: ReadonlySet<string> = new Set([
  'toFrame',
  'toNextFrame',
  'toPainted',
  'cachedToFrame',
  'firstToFrame',
  'monthSwitch',
]);

/** What a number is the time of: how much of it moves with the machine, and how much is the display's (D-473, D-512). */
export const clockOf = (measure: { readonly at: readonly string[] }): Clock => {
  if (measure.at.includes('frames')) return 'frames';
  return measure.at.some((part) => ENDS_AT_A_FRAME.has(part)) ? 'to a frame' : 'script';
};

/**
 * Which numbers of a run are past the line (D-473). A number is judged with the machine taken out of it and out of the
 * history's. Two things are never put down to the machine, for a change can look like a slow one: a run slower in all of
 * its numbers than main's machines differ, and several numbers past the slowest main ever measured. A run with too few
 * numbers to tell the machine by is judged as measured.
 */
const pastTheLine = (
  now: Measured,
  history: readonly Measured[],
  shard: Shard | undefined,
): {
  readonly machine: Machine | undefined;
  readonly judged: ReadonlyMap<string, Judged>;
  readonly past: ReadonlySet<string>;
} => {
  const numbers = ownedBy(shard)
    .filter((measure) => measure.context !== true)
    .map((measure) => ({ name: measure.name, clock: clockOf(measure) }));
  const machine = machineOf(now, history, numbers);
  const machines = history.map((run) => machineOf(run, history, numbers));
  const judged = new Map<string, Judged>();
  for (const { name, clock } of numbers) {
    const value = now[name];
    const past = history.flatMap((run) => run[name] ?? []);
    if (value === undefined || past.length === 0) continue;
    const steady = past.length >= STEADY_FROM;
    const free = machine?.without(name, clock, value) ?? value;
    const before = slowest(
      history.flatMap((run, at) => {
        const one = run[name];
        return one === undefined ? [] : [machines[at]?.without(name, clock, one) ?? one];
      }),
    );
    judged.set(name, {
      plain: jumped(value, slowest(past), steady ? STEADY_FACTOR : UNSTEADY_FACTOR),
      alone: {
        value: free,
        before,
        past:
          machine !== undefined &&
          jumpedOnOneMachine(free, before, steady ? SUSPICIOUS_FACTOR : UNSTEADY_FACTOR),
      },
    });
  }
  const plain = [...judged.values()].filter((one) => one.plain);
  const byThemselves = machine === undefined || plain.length >= TOO_MANY_FOR_THE_MACHINE;
  const everything = machine !== undefined && machine.slower > SLOWEST_MACHINE;
  const past = numbers.filter(({ name, clock }) => {
    const one = judged.get(name);
    if (one === undefined) return false;
    return one.alone.past || (byThemselves && one.plain) || (everything && clock !== 'frames');
  });
  return { machine, judged, past: new Set(past.map(({ name }) => name)) };
};

/**
 * The lines to print, and whether the run regressed against the history, if there is one: `pastLimit` names the numbers
 * that jumped, which main measured on the same runner judges; `missing`, a number main measured and this run did
 * not, which it cannot.
 */
export const judge = (
  now: Measured,
  history: readonly Measured[] | null,
  shard?: Shard,
): {
  readonly regressed: boolean;
  readonly pastLimit: readonly string[];
  readonly missing: boolean;
  readonly lines: readonly string[];
} => {
  const pastLimit: string[] = [];
  let missing = false;
  const newest = history?.at(-1);
  const { machine, judged, past: beyond } = pastTheLine(now, history ?? [], shard);
  const lines: string[] =
    machine === undefined
      ? []
      : [
          `this machine: ${machine.slower.toFixed(2)} times as slow as main’s, by ${String(machine.by)} numbers (D-473)`,
        ];
  for (const { name, context } of ownedBy(shard)) {
    const value = now[name];
    const past = (history ?? []).flatMap((run) => (run[name] === undefined ? [] : [run[name]]));
    const before = past.length === 0 ? undefined : slowest(past);
    const was = before === undefined ? '' : `, was ${before.toFixed(1)} ms`;
    if (context === true) {
      if (value !== undefined)
        lines.push(`${name}: ${value.toFixed(1)} ms${was} (context, not judged)`);
      continue;
    }
    if (value === undefined) {
      if (newest?.[name] === undefined) continue;
      missing = true;
      lines.push(`${name}: not measured${was} — MISSING`);
      continue;
    }
    if (before === undefined && newest !== undefined) {
      // A number the history has never held (a new statistic, #1770): recorded now, compared from the next run.
      lines.push(
        `${name}: ${value.toFixed(1)} ms — NEW, recorded for the next runs, nothing compared`,
      );
      continue;
    }
    const worse = beyond.has(name);
    if (worse) pastLimit.push(name);
    const why = worse ? whyBeyond(judged.get(name)) : '';
    lines.push(`${name}: ${value.toFixed(1)} ms${was}${why}${worse ? ' — REGRESSED' : ''}`);
  }
  return { regressed: missing || pastLimit.length > 0, pastLimit, missing, lines };
};

/** Every trial of the last look, for whoever reads a run that failed. */
const TRIALS_FILE = '.budget/browser-trials.json';

/** The verdict of the trials: each of these numbers, by the test that writes it, against main's in turn on this runner. */
const againstMain = async (
  titles: ReadonlyMap<string, string>,
  { project, shard, folder, mainSource, judgedLater, ...known }: LastLook,
  bench: Bench,
): Promise<Said> => {
  const folders = { main: join(mainSource, FROM), change: folder };
  const { unjudged, ...verdict } = await takeTrials(
    {
      titles,
      run: { project, shard },
      sources: { main: mainSource, change: '.' },
      folders,
      files: ownedBy(shard).map(({ file }) => file),
      read: (side) => measured(folders[side], project, shard, side === 'main'),
      ...known,
    },
    bench,
  );
  if (unjudged === undefined) return verdict;
  if (!judgedLater) {
    const again =
      'not judged, and no later run would before main has it: run this again, for another runner (D-564)';
    return { lines: [...verdict.lines, again], code: verdict.code };
  }
  const next =
    'not judged here, and no failure here: the merge queue measures it again and has to judge it (D-564)';
  return { lines: [...verdict.lines, next], code: 0, outputs: { unjudged: 'true' } };
};

interface LastLook {
  readonly project: string;
  readonly shard: Shard | undefined;
  readonly folder: string;
  readonly mainSource: string;
  /** Whether this leg has run no browser before. */
  readonly unused: boolean;
  readonly trialsFile: string;
  readonly first?: Measured;
  readonly kept?: readonly Measured[] | null;
  readonly timeIsUp: AbortSignal | undefined;
  /** Whether a later run judges what this one had no time for, so that it does not fail here. */
  readonly judgedLater: boolean;
  /** Whether main is the commit of about a week before, which may not measure everything (D-564). */
  readonly weekOld?: boolean;
}

/** What a change to the server alone is held to: asks for main, judges against it, or says there is nothing to measure. */
const judgeServerOnly = async (
  args: readonly string[],
  look: Omit<LastLook, 'mainSource' | 'unused' | 'timeIsUp'>,
  bench: Bench,
): Promise<Said> => {
  const titles = new Map(
    ownedBy(look.shard).flatMap(({ name, waitsForServer }) =>
      waitsForServer === undefined ? [] : [[name, waitsForServer]],
    ),
  );
  const only = 'only the server changed: the client is main’s, and only what waits for the server';
  if (titles.size === 0)
    return { lines: [`${only} could be slower, which this leg does not measure (D-505)`], code: 0 };
  if (args.includes('--needs-main'))
    return { lines: [`${only} is measured, main beside it`], code: 0, outputs: { main: 'true' } };
  const mainSource = optionOf(args, '--main-source');
  if (mainSource === undefined)
    return { lines: ['--server-only takes --needs-main or --main-source <checkout>'], code: 1 };
  const timeIsUp = timeIsUpAt(args, systemClock);
  return await againstMain(titles, { ...look, mainSource, unused: true, timeIsUp }, bench);
};

/** What the command prints, its exit code, and what it hands to the pipeline. */
interface Said {
  readonly lines: readonly string[];
  readonly code: number;
  readonly outputs?: Readonly<Record<string, string>>;
}

/** What the first look found, which the look against main starts from. */
interface FirstLook {
  readonly lines: readonly string[];
  readonly now: Measured;
  readonly history: readonly Measured[] | null;
  readonly pastLimit: readonly string[];
}

/** Asks for main, or judges against it: the numbers that jumped, and on the weekly run every judged one it measured. */
const judgeBesideMain = async (
  args: readonly string[],
  look: Omit<LastLook, 'mainSource' | 'unused' | 'timeIsUp'>,
  { lines, now, history, pastLimit }: FirstLook,
  bench: Bench,
): Promise<Said> => {
  const week = args.includes('--week');
  const { project, shard, folder } = look;
  if (args.includes('--needs-main')) {
    const next = week
      ? 'the week: the commit the last weekly run measured is measured beside every number next, and judges'
      : 'the numbers jumped: main is measured beside them on this runner next, and judges';
    return { lines: [...lines, next], code: 0, outputs: { main: 'true' } };
  }
  const mainSource = optionOf(args, '--main-source');
  if (mainSource === undefined) return { lines, code: 1 };

  const asked = week
    ? ownedBy(shard).flatMap(({ name, context }) =>
        context !== true && now[name] !== undefined ? [name] : [],
      )
    : pastLimit;

  const timeIsUp = timeIsUpAt(args, systemClock);
  const titles = new Map<string, string>();
  for (const { name, file } of ownedBy(shard))
    if (asked.includes(name)) titles.set(name, await testOf(folder, file, project));
  const verdict = await againstMain(
    titles,
    { ...look, mainSource, unused: false, first: now, kept: history, timeIsUp, weekOld: week },
    bench,
  );
  const heading = week
    ? 'the week: “main” from here on is the commit the last weekly run measured'
    : 'the numbers jumped:';
  return { ...verdict, lines: [...lines, heading, ...verdict.lines] };
};

/**
 * The command: read, judge against `--keep` if it exists, and keep the run only if it passed. A run whose numbers jumped is
 * judged against main measured on this runner (`--main-source`); with `--needs-main` the command says only that main's code
 * is needed (`main=true` in `outputs`) and passes, so the pipeline can fetch it before that verdict.
 */
export const main = async (
  args: readonly string[],
  bench: Bench = benchOf(),
  trialsFile: string = TRIALS_FILE,
): Promise<Said> => {
  const project = optionOf(args, '--project');
  if (project === undefined) return { lines: ['budget:browser needs --project <name>'], code: 1 };
  const named = optionOf(args, '--shard');
  const shard = SHARDS.find((candidate) => String(candidate) === named);
  if (named !== undefined && shard === undefined) {
    return {
      lines: [`budget:browser --shard takes ${SHARDS.join(' or ')}, got ${named}`],
      code: 1,
    };
  }
  const folder = optionOf(args, '--from') ?? FROM;
  const look = {
    project,
    shard,
    folder,
    trialsFile,
    judgedLater: args.includes('--judged-later'),
  };
  if (args.includes('--server-only')) return await judgeServerOnly(args, look, bench);
  const now = await measured(folder, project, shard);
  if (Object.keys(now).length === 0) {
    return { lines: [`budget:browser — nothing was measured for ${project}`], code: 1 };
  }
  const keepFile = optionOf(args, '--keep');
  const kept = keepFile === undefined ? undefined : await readJson(keepFile);
  const history = kept === undefined ? null : historyOf(kept);
  const { regressed, missing, pastLimit, lines: judged } = judge(now, history, shard);
  // A regression is not adopted: the next run is judged against the runs that passed. The step that asks for main keeps
  // what held, and the verdict after it is only ever given a run that did not.
  if (keepFile !== undefined && !regressed) {
    const next = [...(history ?? []), now].slice(-HISTORY_LENGTH);
    await Bun.write(keepFile, `${JSON.stringify({ history: next }, null, 2)}\n`);
  }
  const said =
    keepFile !== undefined && history === null
      ? ['no baseline yet: this run is recorded, nothing compared']
      : [];
  const lines = [...said, ...judged];
  if (args.includes('--promote') && !missing) {
    const left =
      'not kept: past the limit of the history, which stays what ordinary runners measured (D-443)';
    return {
      lines: regressed ? [...lines, left] : lines,
      code: 0,
      outputs: { kept: String(!regressed) },
    };
  }
  const week = args.includes('--week');
  if (missing || (!regressed && !week)) return { lines, code: regressed ? 1 : 0 };
  return await judgeBesideMain(args, look, { lines, now, history, pastLimit }, bench);
};

if (import.meta.main) {
  const { lines, code, outputs } = await main(process.argv.slice(2), benchOf(stopSignal()));
  const handed = handOver(outputs, code, process.env['GITHUB_OUTPUT']);
  for (const line of [...lines, ...handed.lines]) console.log(line);
  process.exit(handed.code);
}
