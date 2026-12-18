/**
 * How tall the Overview's rows are (approved design, 2026-11-30; v1.7 §8): comfortable (68) or compact (48). A person's own choice
 * on this device, kept across visits. A project's List no longer reads it: its density is the view's (`views/view-state.ts`,
 * D-394 as amended), and this value reaches it once, as `takeCarriedListDensity` says.
 */
import type { SavedViewDensity } from '@purlay/types';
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

/** Set once this device's value has been offered to the List: never read for the List again. */
export const LIST_DENSITY_CARRIED_KEY = 'purlay.projects.density.carried';

/**
 * What a device's stored density makes of the standard List's: the List's 48 rows were this device's Comfortable, and are the
 * List's Spacious now; a Compact stays Compact. Nothing stored, or a word this build does not know, leaves the List's default.
 */
export const listDensityFromDevice = (stored: string | null): SavedViewDensity | null =>
  stored === 'comfortable' ? 'spacious' : stored === 'compact' ? 'compact' : null;

/**
 * The density the standard List starts at on this device, once: the first call after the release reads the device's value and
 * records that it did, so every later call, in any project, says nothing. A browser that keeps nothing carries nothing.
 */
export const takeCarriedListDensity = (): SavedViewDensity | null => {
  try {
    if (localStorage.getItem(LIST_DENSITY_CARRIED_KEY) !== null) return null;
    localStorage.setItem(LIST_DENSITY_CARRIED_KEY, 'done');
    return listDensityFromDevice(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};
