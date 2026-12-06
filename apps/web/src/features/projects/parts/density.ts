/**
 * How tall the Projects tables' rows are (approved design, 2026-11-30; v1.7 §8): comfortable (List 48, Overview 68) or compact (34,
 * 46). A person's own choice on this device, kept across visits; one value for every table, so the Overview and a project's
 * List always agree.
 */
import { useSyncExternalStore } from 'react';

export type Density = 'comfortable' | 'compact';

const KEY = 'purlay.projects.density';
const listeners = new Set<() => void>();

let fallback: Density = 'comfortable';

const read = (): Density => {
  try {
    return localStorage.getItem(KEY) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    // Storage refused (a private window): the default, and the choice lives for this page only.
    return fallback;
  }
};

export const setDensity = (density: Density): void => {
  fallback = density;
  try {
    localStorage.setItem(KEY, density);
  } catch {
    // Kept in memory only; the next visit starts comfortable.
  }
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useDensity = (): Density => useSyncExternalStore(subscribe, read, () => 'comfortable');
