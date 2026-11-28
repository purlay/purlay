/**
 * Seconds counting down to zero, a second at a time: what a card that says "you can ask again in 28 seconds" reads.
 * Restarted by `start`; stops at zero and when the card goes.
 */
import { useCallback, useEffect, useState } from 'react';

const SECOND_MS = 1000;

export const useCountdown = (): readonly [remaining: number, start: (seconds: number) => void] => {
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (remaining <= 0) return undefined;
    const handle = setTimeout(() => {
      setRemaining((seconds) => seconds - 1);
    }, SECOND_MS);
    return (): void => {
      clearTimeout(handle);
    };
  }, [remaining]);
  const start = useCallback((seconds: number): void => {
    setRemaining(seconds);
  }, []);
  return [remaining, start];
};
