/** When the board's daily run says that it is broken itself (D-474). `board-alarm.ts` asks GitHub and acts. */

/** One job of a run, as GitHub's API tells it. */
export interface Job {
  /** Null while it runs, as the alarm's own does. */
  readonly conclusion: string | null;
  readonly steps: number;
}

/**
 * A job that ran out of time is `cancelled` to GitHub, and so is one that gave way to a newer run (measured
 * 2026-12-23). Only the second never started, and it lost nothing.
 */
const gaveWay = (job: Job): boolean => job.conclusion === 'cancelled' && job.steps === 0;

const broke = (job: Job): boolean =>
  ['failure', 'timed_out', 'cancelled'].includes(job.conclusion ?? '') && !gaveWay(job);

export interface Look {
  /** This run's jobs. */
  readonly now: readonly Job[];
  /** The jobs of the daily run before this one; none when there was no such run. */
  readonly before: readonly Job[];
  /** The number of the alarm's open issue. */
  readonly open: number | undefined;
}

/**
 * One broken run is no alarm: the next one does what it left. The alarm ends with a run whose every job ended well;
 * one that gave way is no proof that it works.
 */
export const alarmFor = ({ now, before, open }: Look): 'open' | 'update' | 'close' | 'none' => {
  if (now.some(broke)) {
    if (open !== undefined) return 'update';
    return before.some(broke) ? 'open' : 'none';
  }
  return open !== undefined && !now.some(gaveWay) ? 'close' : 'none';
};
