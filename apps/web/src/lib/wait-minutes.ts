/**
 * How long a refused person is told to wait: `Retry-After`'s seconds as whole minutes, never fewer than one.
 * A refusal that carried no wait is told a minute — the shortest a person can be asked to wait in words — and held for it.
 */
const SECONDS_IN_MINUTE = 60;

/** What a refusal that carried no wait stands for. */
export const UNSAID_WAIT_SECONDS = SECONDS_IN_MINUTE;

/** A wait as a person is told it: in whole seconds below a minute, else in whole minutes; never none. */
export interface ToldWait {
  readonly unit: 'seconds' | 'minutes';
  readonly count: number;
}

export const toldWait = (seconds: number): ToldWait =>
  seconds < SECONDS_IN_MINUTE
    ? { unit: 'seconds', count: Math.max(1, Math.ceil(seconds)) }
    : { unit: 'minutes', count: waitMinutes(seconds) };

export const waitMinutes = (retryAfterSeconds: number | null): number =>
  Math.max(1, Math.ceil((retryAfterSeconds ?? UNSAID_WAIT_SECONDS) / SECONDS_IN_MINUTE));
