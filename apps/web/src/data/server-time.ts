/**
 * The server's time as this page knows it, for the ids it makes. What is listed by its id is refused under one from the future
 * (D-33), so with a computer whose clock is ahead nothing could be made by the computer's own time.
 *
 * It is measured by the `Date` every answer carries, and the first answer comes before there is anything to make: Chat's clock
 * (`realtime/server-clock.ts`) waits for a live connection, which some networks never let through.
 *
 * An answer gives bounds and no instant: `Date` is a whole second, stamped somewhere between the asking and the answer. A
 * difference that lies within them is left alone, so ids made one after another keep their order; one outside goes to the
 * earlier bound, as early is taken and late is not, and from there only nearer. A computer whose clock is set right meanwhile is measured anew.
 */
import { messageId } from '@purlay/types';
import type { Clock } from '../lib/clock';
import { systemClock } from '../system-clock';

/** What `Date` leaves out: it is cut to the second. */
const DATE_STEP_MS = 1_000;

export interface ServerTime extends Clock {
  /** An answer that came just now to what was asked at `askedAt`, and its `Date`. */
  readonly answered: (askedAt: Date, date: string | null) => void;
}

export const createServerTime = (local: Clock): ServerTime => {
  let ahead = 0;
  return {
    now: (): Date => new Date(local.now().getTime() + ahead),
    answered: (askedAt, date): void => {
      const stamped = date === null ? Number.NaN : Date.parse(date);
      if (Number.isNaN(stamped)) return;
      const least = stamped - local.now().getTime();
      const most = stamped + DATE_STEP_MS - askedAt.getTime();
      if (ahead < least || ahead > most) ahead = least;
    },
  };
};

export const serverTime = createServerTime(systemClock);

/** An id for what is about to be made. */
export const newId = (): string => newIdOf(0);

/** An id for the nth of what is made together, a millisecond after the one before it: listed by their ids, they keep their order. */
export const newIdOf = (nth: number): string =>
  messageId(new Date(serverTime.now().getTime() + nth));
