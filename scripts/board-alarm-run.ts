/** When the board's daily run says that it is broken itself (D-474). `board-alarm.ts` asks GitHub and acts. */

/** One job of a run, as GitHub's API tells it. */
export interface Job {
  readonly name: string;
  /** Null while it runs. */
  readonly conclusion: string | null;
  readonly steps: number;
}

/** A run of the daily work: when it was made, and its jobs. */
export interface DailyRun {
  /** Started by a person and not by GitHub: it counts only when it did all the work. */
  readonly byHand: boolean;
  readonly at: string;
  readonly jobs: readonly Job[];
}

/** The jobs that do the daily run's work. The alarm's own is none: when it breaks, the work is done all the same. */
export const DAILY_JOBS: readonly string[] = ['stages', 'complete', 'milestones'];

/**
 * A job that ran out of time is `cancelled` to GitHub, and so is one that gave way to a newer run (measured
 * 2026-12-23). Only the second never started, and it lost nothing.
 */
const gaveWay = (job: Job): boolean => job.conclusion === 'cancelled' && job.steps === 0;

const isBroken = ({ jobs }: DailyRun): boolean =>
  jobs.some(
    (job) =>
      DAILY_JOBS.includes(job.name) &&
      ['failure', 'timed_out', 'cancelled'].includes(job.conclusion ?? '') &&
      !gaveWay(job),
  );

const isDone = ({ jobs }: DailyRun): boolean =>
  DAILY_JOBS.every((name) => jobs.some((job) => job.name === name && job.conclusion === 'success'));

/** Two days, and two hours for GitHub to start a run late: one broken day is no alarm the day after. */
const LATE_MS = 50 * 3_600_000;

export interface Look {
  /** The runs of the daily work, the newest first, with this one before them when it is one. */
  readonly runs: readonly DailyRun[];
  readonly now: Date;
  /** The number of the alarm's open issue. */
  readonly open: number | undefined;
}

/**
 * One broken run is no alarm: the next one does what it left. Two in a row are, and so are two days without one that is
 * not broken, which is how it shows that GitHub starts none any more. A run that did all its work ends the alarm; one that
 * gave way is no proof that it works.
 */
export const alarmFor = ({ runs: all, now, open }: Look): 'open' | 'update' | 'close' | 'none' => {
  const runs = all.filter((run) => !run.byHand || isDone(run));
  const [last, before] = runs;
  const late = !runs.some((run) => now.getTime() - Date.parse(run.at) <= LATE_MS && !isBroken(run));
  const twice = last !== undefined && before !== undefined && isBroken(last) && isBroken(before);
  if (open === undefined) return late || twice ? 'open' : 'none';
  if (late || last === undefined || isBroken(last)) return 'update';
  return isDone(last) ? 'close' : 'none';
};
