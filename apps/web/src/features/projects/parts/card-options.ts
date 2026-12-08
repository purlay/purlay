/**
 * What a person chose for the Board's cards (UI-C, 2026-12-08): the fields a card shows, and the colour along its left edge, by
 * its status, its priority, or none. A choice of their own on this device, as the density is (`density.ts`), kept per person
 * (`purlay.projects.cardOptions.v1.<personId>`), no server involved. A field's key is the one a saved view's `fields.hidden`
 * takes (`SavedViewDefinition`), so the Board's fields can move into saved views (views spec V14) unchanged. Nothing kept, a
 * value of another version or one this build cannot read is today's card: every field shown, no colour.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { WorkItemPriority } from '@purlay/types';
import type { Hue } from './pill';

/** The fields a card may leave out, in the order the card options list them. Its key and title are always shown. */
export const CARD_FIELDS = [
  'assignee',
  'dates',
  'priority',
  'subItems',
  'dependencies',
  'comments',
] as const;
export type CardField = (typeof CARD_FIELDS)[number];

/** What colours a card's left edge: nothing, its status's tone, or its priority's. */
export const CARD_ACCENTS = ['none', 'status', 'priority'] as const;
export type CardAccent = (typeof CARD_ACCENTS)[number];

export interface CardOptions {
  readonly hidden: ReadonlySet<CardField>;
  readonly accent: CardAccent;
}

export const DEFAULT_CARD_OPTIONS: CardOptions = { hidden: new Set(), accent: 'none' };

/**
 * A priority's colour on a card's edge: only the pressing ones, urgent red and high amber. Medium, low and none draw no bar —
 * a bar for every card is noise, and a blue one would put the accent where the design keeps it off the page.
 */
const PRIORITY_HUE: Readonly<Record<WorkItemPriority, Hue | null>> = {
  urgent: 'red',
  high: 'amber',
  medium: null,
  low: null,
  none: null,
};

/** The colour of a card's edge bar under `accent`, from its priority or its status's hue; none for no bar. */
export const accentHue = (
  accent: CardAccent,
  priority: WorkItemPriority,
  statusHue: Hue,
): Hue | null =>
  accent === 'priority'
    ? PRIORITY_HUE[priority]
    : // A neutral status draws no grey bar: it would read as a hard border, not as a colour.
      accent === 'status' && statusHue !== 'neutral'
      ? statusHue
      : null;

const VERSION = 1;
const PREFIX = `purlay.projects.cardOptions.v${String(VERSION)}.`;

export const cardOptionsKey = (personId: string): string => `${PREFIX}${personId}`;

const isField = (value: unknown): value is CardField =>
  (CARD_FIELDS as readonly unknown[]).includes(value);
const isAccent = (value: unknown): value is CardAccent =>
  (CARD_ACCENTS as readonly unknown[]).includes(value);

/** A kept value as options: what of it this build knows, the default for the rest. */
export const readCardOptions = (kept: string | null): CardOptions => {
  if (kept === null) return DEFAULT_CARD_OPTIONS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(kept);
  } catch {
    return DEFAULT_CARD_OPTIONS;
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_CARD_OPTIONS;
  const record = parsed as Record<string, unknown>;
  if (record['v'] !== VERSION) return DEFAULT_CARD_OPTIONS;
  const hidden = Array.isArray(record['hidden']) ? record['hidden'].filter(isField) : [];
  return {
    hidden: new Set(hidden),
    accent: isAccent(record['accent']) ? record['accent'] : DEFAULT_CARD_OPTIONS.accent,
  };
};

export const writeCardOptions = (options: CardOptions): string =>
  JSON.stringify({
    v: VERSION,
    hidden: CARD_FIELDS.filter((field) => options.hidden.has(field)),
    accent: options.accent,
  });

/** What this page holds where storage refuses (a private window): the choice lives until the page goes. */
const inMemory = new Map<string, string>();
/** The last reading of each key, so the same kept text is the same object and a reader is not drawn again for nothing. */
const readings = new Map<string, { readonly kept: string | null; readonly options: CardOptions }>();
const listeners = new Set<() => void>();

const keptAt = (key: string): string | null => {
  const held = inMemory.get(key);
  if (held !== undefined) return held;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const snapshot = (key: string): CardOptions => {
  const kept = keptAt(key);
  const last = readings.get(key);
  if (last?.kept === kept) return last.options;
  const options = readCardOptions(kept);
  readings.set(key, { kept, options });
  return options;
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useCardOptions = (
  personId: string,
): readonly [CardOptions, (options: CardOptions) => void] => {
  const key = cardOptionsKey(personId);
  const options = useSyncExternalStore(
    subscribe,
    () => snapshot(key),
    () => DEFAULT_CARD_OPTIONS,
  );
  const choose = useCallback(
    (next: CardOptions): void => {
      const kept = writeCardOptions(next);
      try {
        localStorage.setItem(key, kept);
        inMemory.delete(key);
      } catch {
        // Storage refused: kept in memory for this page.
        inMemory.set(key, kept);
      }
      for (const listener of listeners) listener();
    },
    [key],
  );
  return [options, choose];
};
