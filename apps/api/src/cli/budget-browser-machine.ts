/**
 * The speed of the machine a run was measured on, read from the run itself and taken out of its numbers (D-473).
 *
 * CI's runners are machines of several kinds, and most of a browser number's swing between runs of the same code is the
 * machine's: 70 to 90% of the variance of a number that is script. That part is shared by every number of the run, so the
 * middle of their ratios to main's is the machine, and what a number does beyond it is the change. A frame's time is only
 * partly the machine's: one that keeps up with the display takes the display's time on any.
 */
import type { Measured } from './budget-browser';

/** A number as the machine's speed reads it: its name, and whether it is the time of the frames of a movement. */
interface Numbered {
  readonly name: string;
  readonly frames: boolean;
}

const DISPLAY_FRAME_MS = 1000 / 60;
/** A mean frame up to this kept up with the display; the rest is the clock's rounding. */
const KEPT_UP_MS = 17;
/** Fewer other numbers than this cannot tell a slow machine from a change. */
const FEWEST_OTHERS = 2;

const middle = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  const upper = sorted[half] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[half - 1] ?? 0) + upper) / 2;
};

/** Each script number of `run` over the middle of main's: what the machine and the change made of it together. */
const ratiosOf = (
  run: Measured,
  history: readonly Measured[],
  numbers: readonly Numbered[],
): ReadonlyMap<string, number> =>
  new Map(
    numbers.flatMap(({ name, frames }) => {
      const value = run[name];
      const past = history.flatMap((one) => one[name] ?? []);
      return frames || value === undefined || past.length === 0
        ? []
        : [[name, value / middle(past)] as const];
    }),
  );

export interface Machine {
  /** How many times as slow as main's the machine is, and by how many numbers. */
  readonly slower: number;
  readonly by: number;
  /** What `name` would have measured on main's machines, told by the other numbers: it says nothing of its own machine. */
  readonly without: (name: string, frames: boolean, value: number) => number;
}

/** The machine `run` was measured on, or undefined when its numbers are too few to tell. */
export const machineOf = (
  run: Measured,
  history: readonly Measured[],
  numbers: readonly Numbered[],
): Machine | undefined => {
  const ratios = ratiosOf(run, history, numbers);
  if (ratios.size <= FEWEST_OTHERS) return undefined;
  return {
    slower: middle([...ratios.values()]),
    by: ratios.size,
    without: (name, frames, value): number => {
      if (frames && value <= KEPT_UP_MS) return value;
      const others = [...ratios].flatMap(([other, ratio]) => (other === name ? [] : [ratio]));
      const alone = value / middle(others);
      return frames ? Math.max(DISPLAY_FRAME_MS, alone) : alone;
    },
  };
};
