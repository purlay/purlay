/**
 * The option a split button runs by default (buttons v1 §7, D4): the last one the person chose in that place, kept in this
 * browser per person and place (`purlay.addDefault.v1.<personId>.<context>`), no server involved. A choice no longer offered
 * (a type removed, a right lost), a missing key or a refused storage falls back to the first option. Every split and shortcut of
 * the same place reads one value, so a choice made in one changes them all at once.
 */
import { useCallback, useSyncExternalStore } from 'react';

const PREFIX = 'purlay.addDefault.v1.';

export const rememberedKey = (personId: string, context: string): string =>
  `${PREFIX}${personId}.${context}`;

/** What this page holds where storage refuses (a private window): the choice lives until the page goes. */
const inMemory = new Map<string, string>();
const listeners = new Set<() => void>();

const read = (key: string): string | null => {
  if (inMemory.has(key)) return inMemory.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
    inMemory.delete(key);
  } catch {
    // Storage refused: kept in memory for this page.
    inMemory.set(key, value);
  }
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The remembered option when it is still offered, else the first one; none when nothing is offered. */
export const chosenOf = (stored: string | null, offered: readonly string[]): string | undefined =>
  stored !== null && offered.includes(stored) ? stored : offered[0];

export const useRememberedChoice = (
  personId: string,
  context: string,
  offered: readonly string[],
): readonly [string | undefined, (id: string) => void] => {
  const key = rememberedKey(personId, context);
  const stored = useSyncExternalStore(subscribe, () => read(key));
  const choose = useCallback(
    (id: string): void => {
      write(key, id);
    },
    [key],
  );
  return [chosenOf(stored, offered), choose];
};
