import { jest } from 'bun:test';

/** Longer than any timer a mounted screen or a query client sets. */
const AN_HOUR_MS = 60 * 60 * 1_000;

/**
 * Hands the clock back from the fake one with nothing left waiting on it: a timer still set there can stop real timers of the
 * same delay from ever running, in this file and in every file of the run after it.
 */
export const backToRealClock = (): void => {
  jest.advanceTimersByTime(AN_HOUR_MS);
  jest.useRealTimers();
};
