/**
 * How a time is compared with main's where both can be taken on one machine (D-505): main and the change in turn, so what the
 * machine does it does to both, and no more often than the verdict needs.
 *
 * Noise only ever adds time. So a change is refused on two things together: the middle of its trials is far past the middle of
 * main's, and its quickest is past main's quickest as well. One bad minute moves the first and never the second.
 */
import { jumpedOnOneMachine } from './budget-browser-machine';
import { middleOf } from './budget-latency-verdict';

/** The most times each side is measured. A refusal needs all of them, unless the time is up. */
const ROUNDS = 4;
/** With the time up, fewer rounds than this say too little by themselves: `clearedByOneRound`. */
const ENOUGH_ROUNDS = 2;
/** How many times the middle of main's trials the middle of the change's may be. */
const MIDDLE_FACTOR = 1.25;
/** How many times main's quickest trial the change's quickest may be before a middle past its line is believed. */
const QUICKEST_FACTOR = 1.15;
/** A first round this close to main's is the same speed: nothing is measured again. */
const NEAR = 1.05;

export type Side = 'main' | 'change';
/** What one trial measured, by the number's name. */
export type Trial = Readonly<Record<string, number>>;
/** One number's trials on each side, in the order they were taken; `null` is a trial that did not measure it. */
type Taken = Readonly<Record<Side, readonly (number | null)[]>>;
export type Trials = ReadonlyMap<string, Taken>;

const measuredIn = (trials: readonly (number | null)[]): readonly number[] =>
  trials.filter((value) => value !== null);

/** Whether every trial of main's is under `line` and every one of the change's is not: the change crossed a line main holds. */
const crosses = (main: readonly number[], change: readonly number[], line: number): boolean =>
  main.every((value) => value < line) && change.every((value) => value >= line);

/** `known` and as many more trials as are left, each of them `worst`. */
const filled = (known: readonly number[], worst: number): readonly number[] => [
  ...known,
  ...Array.from({ length: ROUNDS - known.length }, () => worst),
];

/**
 * Whether more trials could still refuse the number. Not when its first round was near main's, nor when the middle would hold
 * even if every trial left were endless for the change and nothing for main. A side that did not measure it is settled: failed.
 * So a time is refused by all `ROUNDS` or not at all, but where the time was up first.
 */
const isOpen = ({ main, change }: Taken, line: number): boolean => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  if (before.length < main.length || value.length < change.length) return false;
  if (value.length === ROUNDS) return false;
  const [first, mainFirst] = [value[0], before[0]];
  if (first === undefined || mainFirst === undefined) return true;
  if (crosses(before, value, line)) return true;
  // Asked of the first round alone: one the line held open is judged on what the later ones say, like any other.
  if (value.length === 1 && first <= NEAR * mainFirst) return false;
  return jumpedOnOneMachine(
    middleOf(filled(value, Infinity)),
    middleOf(filled(before, 0)),
    MIDDLE_FACTOR,
  );
};

/**
 * Measures main and the change in turn, main first, each time only the numbers more trials can still refuse, up to `ROUNDS`
 * times. The numbers of one group are measured together, and every group once before any a second time, so a short time leaves
 * none unmeasured for another's fourth round. `line` is one the number may not cross where main does not, whatever the factors
 * say. A `measure` that answers nothing ends it all: the round it was in counts for neither side.
 */
export const inTurn = async (
  groups: readonly (readonly string[])[],
  measure: (side: Side, names: readonly string[]) => Promise<Trial | undefined>,
  line = Infinity,
): Promise<Trials> => {
  const trials = new Map<string, Taken>(
    groups.flat().map((name) => [name, { main: [], change: [] }]),
  );
  const openIn = (names: readonly string[]): (readonly [string, Taken])[] =>
    [...trials].filter(([name, taken]) => names.includes(name) && isOpen(taken, line));
  for (;;) {
    const waiting = groups.filter((names) => openIn(names).length > 0);
    if (waiting.length === 0) return trials;
    for (const names of waiting) {
      const open = openIn(names);
      const asked = open.map(([name]) => name);
      const main = await measure('main', asked);
      const change = main && (await measure('change', asked));
      if (main === undefined || change === undefined) return trials;
      for (const [name, taken] of open) {
        trials.set(name, {
          main: [...taken.main, main[name] ?? null],
          change: [...taken.change, change[name] ?? null],
        });
      }
    }
  }
};

const listed = (values: readonly number[]): string =>
  values.map((value) => value.toFixed(1)).join(', ');

interface Verdict {
  readonly worse: boolean;
  readonly line: string;
}

/**
 * Whether one round is enough to clear a number: the change's pass in it and the `first` it took on this machine before are
 * both within what its quickest may be of main's. That passes fewer slower changes than four rounds do (D-537).
 */
const clearedByOneRound = (value: number, before: number, first: number | undefined): boolean =>
  first !== undefined &&
  [value, first].every((one) => !jumpedOnOneMachine(one, before, QUICKEST_FACTOR));

/** A number the time was up for, with too few rounds to say it is as quick as main's: refused, as what is not known is. */
const notJudged = (name: string, { main, change }: Taken, first?: number): Verdict | undefined => {
  const [value, before] = [change[0], main[0]];
  if (main.length >= ENOUGH_ROUNDS) return undefined;
  if (typeof value !== 'number' || typeof before !== 'number')
    return { worse: true, line: `${name}: NOT JUDGED: the time was up before a round of it` };
  if (clearedByOneRound(value, before, first)) return undefined;
  const took = first === undefined ? '' : ` and ${first.toFixed(1)} before it`;
  return {
    worse: true,
    line: `${name}: NOT JUDGED: ${value.toFixed(1)} ms${took}, main ${before.toFixed(1)} ms, and the time was up after one round`,
  };
};

const verdictOn = (name: string, { main, change }: Taken, line: number): Verdict => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  if (value.length < change.length || value.length === 0)
    return { worse: true, line: `${name}: not measured in every trial — REGRESSED` };
  if (before.length < main.length || before.length === 0)
    return { worse: true, line: `${name}: main did not measure it here — REGRESSED` };
  const [now, was] = [middleOf(value), middleOf(before)];
  const slower =
    jumpedOnOneMachine(now, was, MIDDLE_FACTOR) &&
    jumpedOnOneMachine(Math.min(...value), Math.min(...before), QUICKEST_FACTOR);
  const crossed = crosses(before, value, line);
  const why = [
    ...(slower ? [`${(now / was).toFixed(2)} times main`] : []),
    ...(crossed ? [`past ${String(line)} ms, which main holds here`] : []),
  ];
  return {
    worse: why.length > 0,
    line: `${name}: ${now.toFixed(1)} ms (${listed(value)}), main ${was.toFixed(1)} ms (${listed(before)})${why.length > 0 ? ` — REGRESSED: ${why.join(', ')}` : ''}`,
  };
};

/**
 * Each number's verdict once `inTurn` has settled it under the same `line`, or ended with some still open for want of time:
 * those are judged by the same factors on the rounds they have, and one with a single round by `first` as well, what the change
 * measured on this machine before the trials. No number at all is a failure too.
 */
export const judgeTrials = (
  trials: Trials,
  line = Infinity,
  first: Trial = {},
): { readonly regressed: boolean; readonly lines: readonly string[] } => {
  const verdicts = [...trials].map(([name, taken]) => {
    if (!isOpen(taken, line)) return verdictOn(name, taken, line);
    const unknown = notJudged(name, taken, first[name]);
    if (unknown !== undefined) return unknown;
    const { worse, line: said } = verdictOn(name, taken, line);
    const rounds = `${String(taken.main.length)} of ${String(ROUNDS)}`;
    return { worse, line: `${said} (rounds: ${rounds}, the time was up)` };
  });
  return {
    regressed: verdicts.length === 0 || verdicts.some(({ worse }) => worse),
    lines: verdicts.map((verdict) => verdict.line),
  };
};
