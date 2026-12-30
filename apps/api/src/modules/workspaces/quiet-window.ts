/**
 * The window of a person's quiet hours (D-234) as their row holds it, and whether it holds at an instant: what Deep Work asks
 * of each person it answers for (`deep-work.ts#inDeepWork`). The person's own setting of it is `users/quiet-hours.ts`.
 */
import { isQuietAt, type QuietHours } from '@purlay/types';

/** The days as stored: a bit each, Sunday 1 to Saturday 64 (0066). */
export const toBits = (days: readonly number[]): number =>
  days.reduce((bits, day) => bits | (1 << day), 0);
const fromBits = (bits: number): number[] =>
  [0, 1, 2, 3, 4, 5, 6].filter((day) => (bits & (1 << day)) !== 0);

export interface QuietColumns {
  readonly time_zone: string | null;
  readonly quiet_from: number | null;
  readonly quiet_to: number | null;
  readonly quiet_days: number | null;
}

export const windowOf = (row: QuietColumns): QuietHours | null =>
  row.quiet_from === null || row.quiet_to === null || row.quiet_days === null
    ? null
    : { from: row.quiet_from, to: row.quiet_to, days: fromBits(row.quiet_days) };

/** Whether the person whose columns these are is in their quiet hours at `now`. */
export const isQuietNow = (row: QuietColumns, now: Date): boolean => {
  const window = windowOf(row);
  return window !== null && row.time_zone !== null && isQuietAt(window, row.time_zone, now);
};
