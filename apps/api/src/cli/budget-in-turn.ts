/**
 * How a time is compared with main's where both can be taken on one machine (D-505): main and the change in turn, so what the
 * machine does it does to both, and no more often than the verdict needs.
 *
 * Noise only ever adds time. So a change is refused on two things together: the middle of its trials is far past the middle of
 * main's, and its quickest is past main's quickest as well. One bad minute moves the first and never the second.
 */
import { jumpedOnOneMachine } from './budget-browser-machine';
import { middleOf } from './budget-latency-verdict';

/** The most times each side is measured. A refusal needs all of them. */
const ROUNDS = 4;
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
export type Taken = Readonly<Record<Side, readonly (number | null)[]>>;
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
 * So a time is refused by all `ROUNDS` or not at all.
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
 * times. `line` is one the number may not cross where main does not, whatever the factors say.
 */
export const inTurn = async (
  names: readonly string[],
  measure: (side: Side, names: readonly string[]) => Promise<Trial>,
  line = Infinity,
): Promise<Trials> => {
  const trials = new Map<string, Taken>(names.map((name) => [name, { main: [], change: [] }]));
  for (;;) {
    const open = [...trials].filter(([, taken]) => isOpen(taken, line));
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

interface Verdict {
  readonly worse: boolean;
  readonly line: string;
}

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

/** Each number's verdict once `inTurn` has settled it under the same `line`. No number at all is a failure too. */
export const judgeTrials = (
  trials: Trials,
  line = Infinity,
): { readonly regressed: boolean; readonly lines: readonly string[] } => {
  const verdicts = [...trials].map(([name, taken]) => verdictOn(name, taken, line));
  return {
    regressed: verdicts.length === 0 || verdicts.some(({ worse }) => worse),
    lines: verdicts.map((verdict) => verdict.line),
  };
};
