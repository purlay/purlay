/**
 * What `budget:latency` makes of its numbers, apart from how it takes them (`budget-latency.ts`): what a number may be given
 * main's (D-49, D-267, D-333), and the third look, against main measured again (D-477).
 */

export const BUDGETS = { ackMs: 120, fanOutMs: 200 } as const;
/** A jump: this many times the recorded p95. */
export const REGRESSION_FACTOR = 1.5;
/** Below this a jump is noise: a p95 of 4 ms becoming 7 ms is not a regression anyone feels. */
const NOISE_FLOOR_MS = 20;
/**
 * How far one runner's lowest trial lies from another's with identical code (D-267). Measured: the lowest ACK p95
 * of three trials in 80 `schema` jobs on identical code ran from 9.8 to 17.0 ms, a spread of 7.2 ms, while a single
 * trial ran from 10 to 70 ms; so a stall is not what a jump of the lowest trial has to be told from, a different
 * machine is. A jump must clear that spread with room, or one runner being quicker than the last one is a regression.
 */
export const FLOOR_SPREAD_MS = 10;
/**
 * The same allowance for a hot path timed with the others busy (D-333). Measured: the lowest of three trials of
 * issues' list (projects' since D-364) with chat busy, in the 36 measurements CI's `api-latency` artifacts still kept (2026-11-20 to
 * 2026-11-24, main's and each candidate's), ran from 15.1 to 35.8 ms, a spread of 20.7 ms, against 7.2 ms for chat's ACK.
 * Judged with `FLOOR_SPREAD_MS`, identical code failed 15.2% of the ordered pairs of those 36; with this, 0.2%.
 */
export const LOADED_FLOOR_SPREAD_MS = 20;

/** What a number may be, given the one recorded before it: the most of the factor, the spread of the floor and the noise floor. */
export const limitOf = (
  before: number,
  factor: number = REGRESSION_FACTOR,
  spread: number = FLOOR_SPREAD_MS,
  floor: number = NOISE_FLOOR_MS,
): number => Math.max(before * factor, before + spread, floor);

/** D-49's one rule for a noisy number: it regressed when it is past what `limitOf` allows. */
export const jumped = (
  value: number,
  before: number | undefined,
  factor: number = REGRESSION_FACTOR,
  spread: number = FLOOR_SPREAD_MS,
  floor: number = NOISE_FLOOR_MS,
): boolean => before !== undefined && value > limitOf(before, factor, spread, floor);

/** How many reads of a module's hot path a trial times. */
export const READS_PER_TRIAL = 60;

export interface Latency {
  readonly ackP95Ms: number;
  readonly fanOutP95Ms: number;
  readonly messages: number;
  /** What the people reading projects were answered while the messages were timed; only when they were there. */
  readonly projects?: Tally;
  /** In a run's summary only: each other module's hot path with the others busy, by `<module>/<metric>` (`HOT_PATHS`). */
  readonly loaded?: Loaded;
  /** Diagnostic only. The floor and the regression verdict use the existing round trips. */
  readonly sendTiming?: SendTiming;
}

export interface SendTiming {
  /** Longest wake-up overrun for an existing send pacing sleep in this trial. */
  readonly maxPaceOverrunMs: number;
  readonly fanOutP95?: {
    readonly sendToInsertMs: number;
    readonly insertToPublishMs: number;
    readonly publishToReceiveMs: number;
  };
}

/** What a request of a busy module was told: an answer, or its share's own refusal. */
export interface Tally {
  answered: number;
  refused: number;
}

/** One hot path's p95 while the others were busy: the lowest trial is what is judged, every trial is kept. */
export interface LoadedPath {
  readonly p95Ms: number;
  readonly trials: readonly number[];
}
export type Loaded = Readonly<Record<string, LoadedPath>>;

/** One number's verdict: `name` is its module and metric, and `compared` says whether the baseline had it. */
interface JudgedNumber {
  readonly name: string;
  readonly worse: boolean;
  readonly compared: boolean;
  readonly line: string;
}

/** Every number a measurement holds, judged against the baseline's, if there is one. */
export const judgeEach = (
  now: Latency,
  baseline: Latency | null,
  factor: number = REGRESSION_FACTOR,
): readonly JudgedNumber[] => {
  const rows = [
    ['chat/ack', 'ACK round-trip', now.ackP95Ms, baseline?.ackP95Ms, BUDGETS.ackMs],
    ['chat/fanOut', 'fan-out', now.fanOutP95Ms, baseline?.fanOutP95Ms, BUDGETS.fanOutMs],
  ] as const;
  const chat = rows.map(([name, title, value, before, budget]) => {
    const worse = jumped(value, before, factor);
    const against =
      before === undefined
        ? ''
        : `, was ${before.toFixed(1)} ms, limit ${limitOf(before, factor).toFixed(1)} ms`;
    const verdict = worse ? ' — REGRESSED' : value < budget ? '' : ' — over the budget';
    const line = `${title} p95: ${value.toFixed(1)} ms of ${String(budget)} ms (${String(now.messages)} messages${against})${verdict}`;
    return { name, worse, compared: before !== undefined, line };
  });
  const loaded = Object.entries(now.loaded ?? {}).map(([name, path]) => {
    const before = baseline?.loaded?.[name]?.p95Ms;
    const worse = jumped(path.p95Ms, before, factor, LOADED_FLOOR_SPREAD_MS);
    const against =
      before === undefined
        ? ', no number recorded yet'
        : `, was ${before.toFixed(1)} ms, limit ${limitOf(before, factor, LOADED_FLOOR_SPREAD_MS).toFixed(1)} ms`;
    const line = `${name} with the others busy p95: ${path.p95Ms.toFixed(1)} ms (${String(READS_PER_TRIAL)} reads${against})${worse ? ' — REGRESSED' : ''}`;
    return { name, worse, compared: before !== undefined, line };
  });
  return [...chat, ...loaded];
};

/** The lines to print, and whether the run regressed against the baseline, if there is one. */
export const judge = (
  now: Latency,
  baseline: Latency | null,
  factor: number = REGRESSION_FACTOR,
): { readonly regressed: boolean; readonly lines: readonly string[] } => {
  const numbers = judgeEach(now, baseline, factor);
  return { regressed: numbers.some(({ worse }) => worse), lines: numbers.map(({ line }) => line) };
};

/** A kept measurement, read back; anything else is refused rather than compared with nothing. */
export const readLatency = async (file: string): Promise<Latency> => {
  const read: unknown = await Bun.file(file).json();
  const field = (name: keyof Latency): number | null => {
    const value: unknown =
      typeof read === 'object' && read !== null ? Reflect.get(read, name) : null;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const ackP95Ms = field('ackP95Ms');
  const fanOutP95Ms = field('fanOutP95Ms');
  const messages = field('messages');
  if (ackP95Ms === null || fanOutP95Ms === null || messages === null) {
    throw new Error(`${file} is not a latency measurement`);
  }
  const loaded: unknown =
    typeof read === 'object' && read !== null ? Reflect.get(read, 'loaded') : null;
  return { ackP95Ms, fanOutP95Ms, messages, ...(isLoaded(loaded) ? { loaded } : {}) };
};

/** A recorded `loaded`; one that is not in this shape (a baseline from before it existed) is not compared. */
const isLoaded = (value: unknown): value is Loaded =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every(
    (path: unknown) =>
      typeof path === 'object' &&
      path !== null &&
      typeof Reflect.get(path, 'p95Ms') === 'number' &&
      Number.isFinite(Reflect.get(path, 'p95Ms')),
  );

/** The numbers a run asked main to judge, as its record names them; a record that names none was not asking. */
const askedOf = async (file: string): Promise<readonly string[]> => {
  const read: unknown = await Bun.file(file).json();
  const names: unknown =
    typeof read === 'object' && read !== null ? Reflect.get(read, 'regressedTwice') : null;
  if (
    !Array.isArray(names) ||
    names.length === 0 ||
    !names.every((name): name is string => typeof name === 'string')
  ) {
    throw new Error(`${file} names no number that regressed on both looks`);
  }
  return names;
};

/**
 * The third look (D-477): the numbers that regressed on both looks, as the second measured them, against main measured
 * again on the same runner. A number main's measurement does not hold is a failure: nothing there can clear it.
 */
export const againstMain = async (
  recordFile: string,
  mainFile: string,
): Promise<{ readonly lines: readonly string[]; readonly code: number }> => {
  const names = await askedOf(recordFile);
  const numbers = judgeEach(await readLatency(recordFile), await readLatency(mainFile));
  const asked = names.map((name) => ({ name, judged: numbers.find((one) => one.name === name) }));
  return {
    lines: [
      'regressed on both looks; against main measured again on this runner:',
      ...asked.map(({ name, judged }) =>
        judged?.compared === true ? judged.line : `${name}: not measured on both sides`,
      ),
    ],
    code: asked.every(({ judged }) => judged?.compared === true && !judged.worse) ? 0 : 1,
  };
};
