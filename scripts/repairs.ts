/**
 * What holds every repair the board's workflow makes by itself (D-474): a limit, one path for a dry run, and a
 * line for each in the run's log and on its page.
 *
 * What a repair is, each command decides; one is at most one issue's or one label's. The handover of a released
 * version is not held to this limit: its own is what GitHub counts in the milestone (`release-milestone-run.ts`).
 */
import { appendFileSync } from 'node:fs';

/** GitHub refused a call because the hour's allowance is used up: nothing is wrong, it is only too early. */
export class TooEarly extends Error {}

export interface Repair {
  /** One line, with no text of an issue in it: a runner reads commands in its log. */
  readonly what: string;
  /** Looks again, then writes. False when there was nothing left to do: somebody was faster. */
  readonly run: () => boolean;
}

const MOST = 20;

/** The most anybody may ask for: about what a job has the time to write, and too few to spoil the whole board. */
const HIGHEST = 100;

/** The most repairs one run may make: `MOST`, or the number whoever starts the workflow by hand gives it. */
export const mostRepairs = (said: string | undefined): number => {
  if (said === undefined || said === '') return MOST;
  if (!/^[1-9]\d{0,2}$/.test(said) || Number(said) > HIGHEST)
    throw new Error(`'${said}' is not a number of repairs from 1 to ${String(HIGHEST)}`);
  return Number(said);
};

/**
 * Whether so many repairs are too many to make any of them. Somebody who asked for the highest limit has seen the list, so
 * then the first are made and the others left to the next run: a list longer than that could never be done otherwise.
 */
export const areTooMany = (count: number, most: number): boolean => count > most && most < HIGHEST;

interface Applying {
  readonly dryRun: boolean;
  readonly most: number;
  readonly say: (line: string) => void;
  /**
   * Makes the first `most` and leaves the others to the next run. For what the next run finds again and a person can
   * undo; otherwise more than the limit is a sign that something was read wrong, and none is made.
   */
  readonly leaveRest?: boolean;
}

const howToMake = (count: number): string =>
  count <= HIGHEST
    ? `most_repairs at ${String(count)} or more`
    : `most_repairs at ${String(HIGHEST)}, ${String(Math.ceil(count / HIGHEST))} times: each run makes the next ${String(HIGHEST)}`;

/** Makes each repair. One that fails keeps no other waiting: they are all named in the error at the end. */
export const applyRepairs = (
  repairs: readonly Repair[],
  { dryRun, most, say: tell, leaveRest = false }: Applying,
): void => {
  if (!leaveRest && areTooMany(repairs.length, most)) {
    throw new Error(
      `${String(repairs.length)} repairs in one run, and ${String(most)} is the most: none is made. If they are right, start the board workflow by hand with ${howToMake(repairs.length)}.\n${repairs.map(({ what }) => `- ${what}`).join('\n')}`,
    );
  }
  const failed: string[] = [];
  for (const { what, run } of repairs.slice(0, most)) {
    if (dryRun) {
      tell(`would be done: ${what}`);
      continue;
    }
    try {
      if (run()) tell(what);
      else console.log(`nothing left to do: ${what}`);
    } catch (error) {
      if (error instanceof TooEarly) throw error;
      failed.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (repairs.length > most)
    tell(
      `${String(repairs.length - most)} more are left to the next run: ${String(most)} is the most`,
    );
  if (failed.length > 0)
    throw new Error(
      `${String(failed.length)} of ${String(Math.min(repairs.length, most))} repairs failed:\n${failed.map((line) => `- ${line}`).join('\n')}`,
    );
};

/** Says a line in the log and, in a workflow, on the run's page. */
export const say = (line: string, page = process.env['GITHUB_STEP_SUMMARY']): void => {
  console.log(line);
  if (page !== undefined && page !== '') appendFileSync(page, `- ${line}\n`);
};
