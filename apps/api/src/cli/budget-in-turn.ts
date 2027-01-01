/**
 * How a time is compared with main's where both can be taken on one machine (D-505): main and the change in turn, so what the
 * machine does it does to both, and no more often than the verdict needs.
 *
 * Noise only ever adds time. So a change is refused on two things together: the middle of its trials is far past the middle of
 * main's, and its quickest is past main's quickest as well. One bad minute moves the first and never the second.
 */
import { jumpedOnOneMachine } from './budget-browser-machine';
import { middleOf } from './budget-latency-verdict';

/** The most times each side is measured. A change is called slower only after all of them (D-564). */
const ROUNDS = 4;
/** With the time up, fewer rounds than this do not clear a number by themselves: `clearedByOneRound`. */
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
 * So a time is called slower by all `ROUNDS` or not at all.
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

const listed = (values: readonly number[]): string =>
  values.map((value) => value.toFixed(1)).join(', ');

interface Verdict {
  readonly says: 'held' | 'regressed' | 'not judged' | 'not compared';
  readonly line: string;
}

/**
 * Whether one round is enough to clear a number: the change's pass in it and the `first` it took on this machine before are
 * both within what its quickest may be of main's. That passes fewer slower changes than four rounds do (D-537).
 */
const clearedByOneRound = (value: number, before: number, first: number | undefined): boolean =>
  first !== undefined &&
  [value, first].every((one) => !jumpedOnOneMachine(one, before, QUICKEST_FACTOR));

/** What the rounds of both sides measured, as it is said, and what in them makes the change slower than main, if anything does. */
const compared = (
  before: readonly number[],
  value: readonly number[],
  line: number,
): { readonly said: string; readonly slower: readonly string[] } => {
  const [now, was] = [middleOf(value), middleOf(before)];
  const isSlower =
    jumpedOnOneMachine(now, was, MIDDLE_FACTOR) &&
    jumpedOnOneMachine(Math.min(...value), Math.min(...before), QUICKEST_FACTOR);
  return {
    said: `${now.toFixed(1)} ms (${listed(value)}), main ${was.toFixed(1)} ms (${listed(before)})`,
    slower: [
      ...(isSlower ? [`${(now / was).toFixed(2)} times main`] : []),
      ...(crosses(before, value, line) ? [`past ${String(line)} ms, which main holds here`] : []),
    ],
  };
};

const verdictOn = (
  name: string,
  { main, change }: Taken,
  line: number,
  mainMayLack: boolean,
): Verdict => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  if (value.length < change.length || value.length === 0)
    return { says: 'regressed', line: `${name}: not measured in every trial — REGRESSED` };
  if (before.length < main.length || before.length === 0)
    return mainMayLack
      ? {
          says: 'not compared',
          line: `${name}: NOT COMPARED: the older commit did not measure it`,
        }
      : { says: 'regressed', line: `${name}: main did not measure it here — REGRESSED` };
  const { said, slower } = compared(before, value, line);
  return slower.length === 0
    ? { says: 'held', line: `${name}: ${said}` }
    : { says: 'regressed', line: `${name}: ${said} — REGRESSED: ${slower.join(', ')}` };
};

/**
 * A number the time was up for while more trials could still refuse it. It is cleared by the rounds there are, if they clear it.
 * If they do not, they are too few to call it slower: the same code is past both factors on two or three rounds of a slow
 * runner (D-564), so nothing was judged.
 */
const verdictCutShort = (
  name: string,
  { main, change }: Taken,
  line: number,
  first: number | undefined,
): Verdict => {
  const [before, value] = [measuredIn(main), measuredIn(change)];
  const [mainFirst, changeFirst] = [before[0], value[0]];
  const notJudged = (why: string): Verdict => ({
    says: 'not judged',
    line: `${name}: NOT JUDGED: ${why}`,
  });
  if (mainFirst === undefined || changeFirst === undefined)
    return notJudged('the time was up before a round of it');
  if (before.length < ENOUGH_ROUNDS && !clearedByOneRound(changeFirst, mainFirst, first)) {
    const took = first === undefined ? '' : ` and ${first.toFixed(1)} before it`;
    return notJudged(
      `${changeFirst.toFixed(1)} ms${took}, main ${mainFirst.toFixed(1)} ms, and the time was up after one round`,
    );
  }
  const { said, slower } = compared(before, value, line);
  const rounds = `(rounds: ${String(before.length)} of ${String(ROUNDS)}, the time was up)`;
  return slower.length === 0
    ? { says: 'held', line: `${name}: ${said} ${rounds}` }
    : notJudged(`${said}, ${slower.join(', ')} on too few rounds to call it slower ${rounds}`);
};

/**
 * Measures main and the change in turn, main first, each time only the numbers more trials can still refuse, up to `ROUNDS`
 * times. The numbers of one group are measured together, and every group once before any a second time, so a short time leaves
 * none unmeasured for another's fourth round. After that the groups with a number in doubt go first: one the rounds so far
 * would not clear if the time were up now, with `first` as `judgeTrials` takes it. `line` is one the number may not cross
 * where main does not, whatever the factors say. A `measure` that answers nothing ends it all: the round it was in counts for
 * neither side.
 */
export const inTurn = async (
  groups: readonly (readonly string[])[],
  measure: (side: Side, names: readonly string[]) => Promise<Trial | undefined>,
  line = Infinity,
  first: Trial = {},
): Promise<Trials> => {
  const trials = new Map<string, Taken>(
    groups.flat().map((name) => [name, { main: [], change: [] }]),
  );
  const openIn = (names: readonly string[]): (readonly [string, Taken])[] =>
    [...trials].filter(([name, taken]) => names.includes(name) && isOpen(taken, line));
  const isInDoubt = (names: readonly string[]): boolean =>
    openIn(names).some(
      ([name, taken]) => verdictCutShort(name, taken, line, first[name]).says !== 'held',
    );
  for (;;) {
    const waiting = groups.filter((names) => openIn(names).length > 0);
    if (waiting.length === 0) return trials;
    const inDoubt = waiting.filter(isInDoubt);
    for (const names of inDoubt.length > 0 ? inDoubt : waiting) {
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

/** What the trials say together: one number that is slower is a regression, whatever else was not judged. */
export interface Judgement {
  readonly regressed: boolean;
  /** Whether the time was up before the rounds that would have judged a number. Who asked decides what that means. */
  readonly unjudged: boolean;
  /** The numbers an older main does not measure, where it may (`mainMayLack`): neither held nor slower. */
  readonly uncompared: readonly string[];
  readonly lines: readonly string[];
}

/**
 * Each number's verdict once `inTurn` has settled it under the same `line`, or ended with some still open for want of time,
 * with `first`, what the change measured on this machine before the trials. No number at all is a failure too.
 * `mainMayLack` is for a main days older than the change (the weekly run, D-564): what it does not measure is new or renamed
 * since, and is not compared.
 */
export const judgeTrials = (
  trials: Trials,
  line = Infinity,
  first: Trial = {},
  mainMayLack = false,
): Judgement => {
  const verdicts = [...trials].map(([name, taken]) => ({
    name,
    ...(isOpen(taken, line)
      ? verdictCutShort(name, taken, line, first[name])
      : verdictOn(name, taken, line, mainMayLack)),
  }));
  return {
    uncompared: verdicts.filter(({ says }) => says === 'not compared').map(({ name }) => name),
    regressed: verdicts.length === 0 || verdicts.some(({ says }) => says === 'regressed'),
    unjudged: verdicts.some(({ says }) => says === 'not judged'),
    lines: verdicts.map((verdict) => verdict.line),
  };
};
