/**
 * The browser budgets on a shared runner (`PRD.md` §5, D-49): cold load, keystroke to paint and the
 * channel switch, each as the middle of its run, as the browser tests measured them (`apps/web/e2e/performance.e2e.ts` writes each
 * to `test-results/performance/<measure>-<project>.json`), and the projects' 5 000-item project
 * (`apps/web/e2e/projects-performance.e2e.ts`, D-369).
 *
 *   bun run budget:browser -- --project <name> [--shard <1|2|3>] [--from <folder>] [--keep <file>] [--needs-main | --main-source <checkout> [--until <seconds since 1970>] | --promote] [--server-only]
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
import { benchOf, takeTrials, type Bench } from './budget-browser-trials';
import { optionOf } from './command-option';
import { jumped, REGRESSION_FACTOR } from './budget-latency-verdict';
import { handOver } from './pipeline-answer';
import { timeIsUpAt } from './budget-browser-time';
import { systemClock } from '../platform/clock';
import { stopSignal } from './stop-signal';

/**
 * The measuring files run on up to three runners a project (#1713): one pass of them all took 10 to 11.6 minutes, and a
 * regression measured again made it twice that against a 20-minute job. The second shard is the projects' 5 000-item
 * world's List, saved views and Board (`projects-performance.e2e.ts`), the third its Timeline, Calendar, full Board column,
 * New item split and List with Labels shown (`projects-performance-plan.e2e.ts`: the world's one file was the longest leg,
 * so it is two); the first is every other file that writes a measurement. The split is by file, not by Playwright's
 * `--shard`, which counts tests: adding one must not move a measurement to another runner unseen.
 * `apps/web/playwright.config.ts` holds the same three sets of files (`MEASURING_SHARDS`), and a test lists both.
 */
export type Shard = 1 | 2 | 3;
const SHARDS: readonly Shard[] = [1, 2, 3];

/**
 * The shard a measure's file belongs to. A name is checked against the third shard's views first: `projects-board-column-`
 * also begins `projects-board-`, and `projects-list-labels-` `projects-list-`, which are the second's.
 */
const shardOf = (file: string): Shard => {
  if (/^projects-(timeline|calendar|board-column|buttons|list-labels)-/.test(file)) return 3;
  return file.startsWith('projects-') ? 2 : 1;
};

/**
 * Each number: its name in the report, the file it is in, and where in that file. The middle of
 * each run, not its tail: a p95 of twenty is the second-worst of twenty, one stall on a shared
 * machine moves it by half, and a gate that fails on one stall is re-run until nobody reads it
 * (D-49). A real slowdown moves the median. The tests still hold the p95s to their lines.
 */
/**
 * A scroll or a zoom is judged by the mean of its frame times, not by their median (#1770). The median of a run of
 * frames sits on the display's refresh steps (16.7, 33.3, 50 ms), so a runner a few frames slower moved it a whole step
 * and failed a gate whose limit is a ratio of the last step; the mean over the same fixed, time-driven interaction is
 * continuous (it is the interval over the frame count), so it moves with the slowdown and not with the step. The
 * median is still printed, for context, and never judged.
 */
const frameTimes = (
  name: string,
  file: string,
  at: readonly string[],
): readonly { name: string; file: string; at: readonly string[]; context?: true }[] => [
  { name: `${name}, frame mean`, file, at: [...at, 'frames', 'mean'] },
  { name: `${name}, frame median`, file, at: [...at, 'frames', 'p50'], context: true },
];

export const MEASURES = [
  {
    name: 'cold load, median of five',
    file: 'cold-load',
    at: ['elapsed'],
    waitsForServer:
      'performance.e2e.ts cold load to an interactive channel with a warm cache is under a second and a half',
  },
  {
    name: 'keystroke to the document, median',
    file: 'keystroke-to-paint',
    at: ['toDocument', 'p50'],
  },
  {
    name: 'keystroke to the next frame, median',
    file: 'keystroke-to-paint',
    at: ['toNextFrame', 'p50'],
  },
  { name: 'channel switch, median', file: 'channel-switch', at: ['p50'] },
  {
    name: 'channel switch back after 2000 messages were read, median',
    file: 'feed-scale',
    at: ['loaded-2000', 'switchBack', 'p50'],
  },
  // The projects' 5 000-item project (`projects-performance.e2e.ts`, D-369): the middle of each run at 4× CPU, and the
  // first openings at 1×, which happen once a page and have no middle.
  ...frameTimes('projects List scroll at 4× CPU', 'projects-list-cpu4', ['scroll']),
  // The same List grouped by status, every group open, flung as the plan was (D-445).
  ...frameTimes('projects List scroll grouped at 4× CPU', 'projects-list-cpu4', ['groupedScroll']),
  // Every column shown at its widest, scrolled sideways with Item pinned, at 1× (D-433).
  ...frameTimes('projects List sideways scroll at 1× CPU', 'projects-list-cpu1', ['sideways']),
  // On that List, a column's grip carried narrower and back at 1× (D-440).
  ...frameTimes('projects List column resize at 1× CPU', 'projects-list-cpu1', ['resize']),
  {
    name: 'projects branch at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['branch', 'toFrame', 'p50'],
  },
  {
    name: 'projects status change at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['status', 'toFrame', 'p50'],
  },
  // The keyboard's step at 4× CPU (D-446): ↓ among the rows, and → and ↓ among an item's cells.
  {
    name: 'projects row step at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['rowStep', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell step at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['cellStep', 'toFrame', 'p50'],
  },
  // A cell edited in place at 4× CPU (D-448): its editor opened, to the frame; its save, in the document before the server.
  {
    name: 'projects cell editor at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell saved at 4× CPU, to the document, median',
    file: 'projects-list-cpu4',
    at: ['cellSaved', 'toDocument', 'p50'],
  },
  // A cell's menu at 4× CPU (D-448, plan PR 9a): opened by Enter, to the frame; a choice in it, painted before the server.
  {
    name: 'projects cell menu at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['menuOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects cell choice at 4× CPU, to the document, median',
    file: 'projects-list-cpu4',
    at: ['choicePainted', 'toDocument', 'p50'],
  },
  // A same-field conflict's dialog at 4× CPU (D-448, plan PR 9b): from the item's answer read after the refusal, to its frame.
  {
    name: 'projects cell conflict dialog at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['conflictOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects sort of three keys at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['sort', 'toFrame', 'p50'],
  },
  {
    name: 'projects grouping change at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['grouping', 'toFrame', 'p50'],
  },
  {
    name: 'projects group fold at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['fold', 'toFrame', 'p50'],
  },
  {
    name: 'projects panel at 4× CPU, to the frame, median',
    file: 'projects-list-cpu4',
    at: ['panel', 'toFrame', 'p50'],
  },
  // The List with Labels shown, every item wearing three of a hundred (D-439, plan PR 12), at 4× CPU.
  ...frameTimes('projects List scroll with Labels at 4× CPU', 'projects-list-labels-cpu4', [
    'scroll',
  ]),
  {
    name: 'projects labels editor at 4× CPU, to the frame, median',
    file: 'projects-list-labels-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    name: 'projects grouping by label at 4× CPU, to the frame, median',
    file: 'projects-list-labels-cpu4',
    at: ['byLabel', 'toFrame', 'p50'],
  },
  // The List with a project's eight fields shown, every item holding a value in each (D-457), at 4× CPU: scrolled, a select
  // field's editor opened, and a choice saved, in the document before the server.
  ...frameTimes('projects List scroll with eight fields at 4× CPU', 'projects-list-fields-cpu4', [
    'scroll',
  ]),
  {
    name: 'projects field editor at 4× CPU, to the frame, median',
    file: 'projects-list-fields-cpu4',
    at: ['editorOpen', 'toFrame', 'p50'],
  },
  {
    // "Onto": the way back to Status is not in it. Its name was "by a field" while it was, so main's older runs, which mix the
    // two, are not what it is held to (#2189).
    name: 'projects grouping onto a field at 4× CPU, to the frame, median',
    file: 'projects-list-fields-cpu4',
    at: ['fieldGrouping', 'toFrame', 'p50'],
  },
  {
    name: 'projects field saved at 4× CPU, to the document, median',
    file: 'projects-field-saved-cpu4',
    at: ['fieldSaved', 'toDocument', 'p50'],
  },
  {
    name: 'projects first panel at 1× CPU',
    file: 'projects-list-cpu1',
    at: ['panel', 'firstToFrame'],
  },
  ...frameTimes('projects Board column scroll at 4× CPU', 'projects-board-cpu4', ['columnScroll']),
  ...frameTimes('projects card drag at 4× CPU', 'projects-board-cpu4', ['drag']),
  // A Board column of over a hundred cards, every one drawn (the typical project): a card picked up and put back with Escape,
  // and carried over the next column's cards, at 4× CPU (D-369). The put back to its frame painted, not to the frame's
  // callbacks, which its restyle of the board fell before or after by the key-up's timing (#1937, D-443 as amended).
  {
    name: 'projects card picked up from a full column at 4× CPU, to the frame, median',
    file: 'projects-board-column-cpu4',
    at: ['pickup', 'toFrame', 'p50'],
  },
  {
    name: 'projects card put back with Escape on a full column at 4× CPU, to the frame painted, median',
    file: 'projects-board-column-cpu4',
    at: ['cancel', 'toPainted', 'p50'],
  },
  ...frameTimes(
    'projects card carried over a full column at 4× CPU',
    'projects-board-column-cpu4',
    ['move'],
  ),
  {
    name: 'projects cached view switch at 4× CPU, median',
    file: 'projects-board-cpu4',
    at: ['viewSwitch', 'cachedToFrame', 'p50'],
  },
  // The Timeline (D-398): its rows scrolled every branch open, and its zoom swept by Ctrl + wheel, at 4× CPU.
  ...frameTimes('projects Timeline scroll at 4× CPU', 'projects-timeline-cpu4', ['scroll']),
  ...frameTimes('projects Timeline zoom at 4× CPU', 'projects-timeline-cpu4', ['zoom']),
  // The same with 10 000 blocks links, their arrows drawn for the rows in sight and the critical path on (D-403).
  ...frameTimes('projects Timeline with links, scroll at 4× CPU', 'projects-timeline-links-cpu4', [
    'scroll',
  ]),
  ...frameTimes('projects Timeline with links, zoom at 4× CPU', 'projects-timeline-links-cpu4', [
    'zoom',
  ]),
  // The Calendar (D-406): a month of 1 000 dated items drawn from nothing and changed, and a chip dragged, at 4× CPU.
  {
    name: 'projects Calendar drawn at 4× CPU, to the frame, median',
    file: 'projects-calendar-cpu4',
    at: ['viewSwitch', 'cachedToFrame', 'p50'],
  },
  {
    name: 'projects Calendar month changed at 4× CPU, to the frame, median',
    file: 'projects-calendar-cpu4',
    at: ['monthSwitch', 'p50'],
  },
  ...frameTimes('projects Calendar chip drag at 4× CPU', 'projects-calendar-cpu4', ['drag']),
  {
    name: 'projects first Board at 1× CPU',
    file: 'projects-board-cpu1',
    at: ['viewSwitch', 'firstToFrame'],
  },
].map((measure) => ({
  ...measure,
  shard: shardOf(measure.file),
})) as readonly {
  readonly name: string;
  readonly file: string;
  readonly at: readonly string[];
  readonly shard: Shard;
  /** Printed beside the judged numbers and never judged: it can neither regress nor go missing. */
  readonly context?: true;
  /** The test of a number that has the server's time in it, by its full title: what a change to the server alone can slow. */
  readonly waitsForServer?: string;
}[];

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
  { project, shard, folder, mainSource, ...known }: LastLook,
  bench: Bench,
): Promise<Said> => {
  const folders = { main: join(mainSource, FROM), change: folder };
  return await takeTrials(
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
  const look = { project, shard, folder, trialsFile };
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
  if (!regressed || missing) return { lines, code: regressed ? 1 : 0 };
  if (args.includes('--needs-main')) {
    const next = 'the numbers jumped: main is measured beside them on this runner next, and judges';
    return { lines: [...lines, next], code: 0, outputs: { main: 'true' } };
  }
  const mainSource = optionOf(args, '--main-source');
  if (mainSource === undefined) return { lines, code: 1 };

  const timeIsUp = timeIsUpAt(args, systemClock);
  const titles = new Map<string, string>();
  for (const { name, file } of ownedBy(shard))
    if (pastLimit.includes(name)) titles.set(name, await testOf(folder, file, project));
  const verdict = await againstMain(
    titles,
    { ...look, mainSource, unused: false, first: now, kept: history, timeIsUp },
    bench,
  );
  return { lines: [...lines, 'the numbers jumped:', ...verdict.lines], code: verdict.code };
};

if (import.meta.main) {
  const { lines, code, outputs } = await main(process.argv.slice(2), benchOf(stopSignal()));
  const handed = handOver(outputs, code, process.env['GITHUB_OUTPUT']);
  for (const line of [...lines, ...handed.lines]) console.log(line);
  process.exit(handed.code);
}
