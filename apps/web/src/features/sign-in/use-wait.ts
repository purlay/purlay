/**
 * A wait the server asked for, as it is told, or `null` when there is none. It is kept as the moment it ends, not as
 * ticks counted: a tab in the background runs its timers late, and it must not hold a person longer than the server does.
 */
import { useCallback, useEffect, useState } from 'react';
import { toldWait, UNSAID_WAIT_SECONDS } from '../../lib/wait-minutes';
import { systemClock } from '../../system-clock';
import { waitWords, type WaitedFor, type WaitWords } from './wait-words';

const SECOND_MS = 1000;

const now = (): number => systemClock.now().getTime();

export interface Wait {
  /** What is said of it now, how long is left with it. */
  readonly told: WaitWords | null;
  /** Starts a wait of `seconds` (`Retry-After`) for `what`, and answers what is said of it. */
  readonly start: (what: WaitedFor, seconds: number | null) => WaitWords;
  readonly clear: () => void;
}

export const useWait = (): Wait => {
  const [ends, setEnds] = useState<{ readonly what: WaitedFor; readonly at: number } | null>(null);
  const [told, setTold] = useState<WaitWords | null>(null);
  const clear = useCallback((): void => {
    setEnds(null);
    setTold(null);
  }, []);
  const start = useCallback((what: WaitedFor, seconds: number | null): WaitWords => {
    const wait = seconds ?? UNSAID_WAIT_SECONDS;
    const first = waitWords(what, toldWait(wait));
    setEnds({ what, at: now() + wait * SECOND_MS });
    setTold(first);
    return first;
  }, []);
  useEffect(() => {
    if (ends === null) return undefined;
    const tick = setInterval(() => {
      const left = (ends.at - now()) / SECOND_MS;
      if (left <= 0) {
        clear();
        return;
      }
      const next = waitWords(ends.what, toldWait(left));
      // The same words are the same state: a minute is not drawn sixty times.
      setTold((last) => (last?.key === next.key && last.count === next.count ? last : next));
    }, SECOND_MS);
    return (): void => {
      clearInterval(tick);
    };
  }, [ends, clear]);
  return { told, start, clear };
};
