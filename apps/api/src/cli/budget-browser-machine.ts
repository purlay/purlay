/**
 * The speed of the machine a run was measured on, read from the run itself and taken out of its numbers (D-473).
 *
 * CI's runners are machines of several kinds, and most of a browser number's swing between runs of the same code is the
 * machine's: 70 to 90% of the variance of a number that is script. That part is shared by every number of the run, so the
 * middle of their ratios to main's is the machine, and what a number does beyond it is the change. A frame's time is only
 * partly the machine's: one that keeps up with the display takes the display's time on any. So is a time that ends at a
 * frame: the wait for that frame is the display's (D-512).
 */
import type { Measured } from './budget-browser';
import { jumped, middleOf } from './budget-latency-verdict';

/**
 * What a number is the time of: script alone, the mean of a movement's frames, or script and then the wait for the frame
 * that shows it.
 */
export type Clock = 'script' | 'frames' | 'to a frame';

/** A number as the machine's speed reads it. */
interface Numbered {
  readonly name: string;
  readonly clock: Clock;
}

/**
 * What a jump must clear besides the factor when no difference between machines is in it (D-473): 10 and 20 ms are that
 * difference's, and hid a keystroke gone from 9 to 18 ms. Without it a number of 10 ms swings by about one.
 */
const SAME_MACHINE_SPREAD_MS = 5;
const SAME_MACHINE_FLOOR_MS = 10;
/** A jump between two numbers of one machine: taken on it, or with each one’s own machine taken out. */
export const jumpedOnOneMachine = (value: number, before: number, factor: number): boolean =>
  jumped(value, before, factor, SAME_MACHINE_SPREAD_MS, SAME_MACHINE_FLOOR_MS);

const DISPLAY_FRAME_MS = 1000 / 60;
/** A mean frame up to this kept up with the display; the rest is the clock's rounding. */
const KEPT_UP_MS = 17;
/** The wait for the next frame is anything from none to a whole one; its middle is taken for it (D-512). */
const WAIT_FOR_FRAME_MS = DISPLAY_FRAME_MS / 2;
/** Fewer other numbers than this cannot tell a slow machine from a change. */
const FEWEST_OTHERS = 2;

/** What main's machines would have made of `value`, measured on one `slower` times as slow. The display's part stays. */
const withoutMachine = (clock: Clock, value: number, slower: number): number => {
  if (clock === 'script') return value / slower;
  if (clock === 'frames') {
    return value <= KEPT_UP_MS ? value : Math.max(DISPLAY_FRAME_MS, value / slower);
  }
  const wait = Math.min(value, WAIT_FOR_FRAME_MS);
  return wait + (value - wait) / slower;
};

/** Each number of `run` but the frames' over the middle of main's: what the machine and the change made of it together. */
const ratiosOf = (
  run: Measured,
  history: readonly Measured[],
  numbers: readonly Numbered[],
): ReadonlyMap<string, number> =>
  new Map(
    numbers.flatMap(({ name, clock }) => {
      const value = run[name];
      const past = history.flatMap((one) => one[name] ?? []);
      return clock === 'frames' || value === undefined || past.length === 0
        ? []
        : [[name, value / middleOf(past)] as const];
    }),
  );

export interface Machine {
  /** How many times as slow as main's the machine is, and by how many numbers. */
  readonly slower: number;
  readonly by: number;
  /** What `name` would have measured on main's machines, told by the other numbers: it says nothing of its own machine. */
  readonly without: (name: string, clock: Clock, value: number) => number;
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
    slower: middleOf([...ratios.values()]),
    by: ratios.size,
    without: (name, clock, value): number => {
      const others = [...ratios].flatMap(([other, ratio]) => (other === name ? [] : [ratio]));
      return withoutMachine(clock, value, middleOf(others));
    },
  };
};
