/**
 * A wait the server asked for, as whole minutes left, or `null` when there is none. It is kept as the moment it ends, not as
 * ticks counted: a tab in the background runs its timers late, and it must not hold a person longer than the server does.
 */
import { useCallback, useEffect, useState } from 'react';
import { waitMinutes } from '../../lib/wait-minutes';
import { systemClock } from '../../system-clock';

const SECOND_MS = 1000;
/** What a refusal that carried no wait holds for, as `waitMinutes` tells it. */
const UNSAID_WAIT_SECONDS = 60;

const now = (): number => systemClock.now().getTime();

export interface Wait {
  readonly minutes: number | null;
  /** Starts a wait of `seconds` (`Retry-After`) and answers how many minutes it is told as. */
  readonly start: (seconds: number | null) => number;
  readonly clear: () => void;
}

export const useWait = (): Wait => {
  const [until, setUntil] = useState<number | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const clear = useCallback((): void => {
    setUntil(null);
    setMinutes(null);
  }, []);
  const start = useCallback((seconds: number | null): number => {
    const told = waitMinutes(seconds);
    setUntil(now() + (seconds ?? UNSAID_WAIT_SECONDS) * SECOND_MS);
    setMinutes(told);
    return told;
  }, []);
  useEffect(() => {
    if (until === null) return undefined;
    const tick = setInterval(() => {
      const left = (until - now()) / SECOND_MS;
      if (left <= 0) clear();
      else setMinutes(waitMinutes(left));
    }, SECOND_MS);
    return (): void => {
      clearInterval(tick);
    };
  }, [until, clear]);
  return { minutes, start, clear };
};
