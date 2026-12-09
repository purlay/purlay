/**
 * What a person chose for the Board's cards (UI-C, 2026-12-08): the colour along a card's left edge, by its status, its priority,
 * or none. A choice of their own on this device, kept per person (`purlay.projects.cardOptions.v1.<personId>`), no server
 * involved. The fields a card shows are not here: they are the view's Fields (`view-fields.ts` `BOARD_FIELDS`), kept with the
 * view as the List's columns are; a value kept before they moved there still holds them, and only its colour is read. Nothing
 * kept, a value of another version or one this build cannot read is today's card: no colour.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { WorkItemPriority } from '@purlay/types';
import type { Hue } from './pill';

/** What colours a card's left edge: nothing, its status's tone, or its priority's. */
export const CARD_ACCENTS = ['none', 'status', 'priority'] as const;
export type CardAccent = (typeof CARD_ACCENTS)[number];

/**
 * The colours offered where cards stand: on columns of statuses (the Board, today always), a status colour would only repeat
 * its column's, so it is not offered there (the owner, 2026-12-09); elsewhere every colour is.
 */
export const offeredAccents = (columnsAreStatuses: boolean): readonly CardAccent[] =>
  columnsAreStatuses ? CARD_ACCENTS.filter((accent) => accent !== 'status') : CARD_ACCENTS;

/** The colour a kept choice draws where cards stand: one not offered there (a Status kept before) is none. */
export const shownAccent = (accent: CardAccent, columnsAreStatuses: boolean): CardAccent =>
  offeredAccents(columnsAreStatuses).includes(accent) ? accent : 'none';

/** The Board groups its columns by status and by nothing else yet: the one place that says so for its card options. */
export const BOARD_COLUMNS_ARE_STATUSES = true;

export interface CardOptions {
  readonly accent: CardAccent;
}

export const DEFAULT_CARD_OPTIONS: CardOptions = { accent: 'none' };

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
  return { accent: isAccent(record['accent']) ? record['accent'] : DEFAULT_CARD_OPTIONS.accent };
};

export const writeCardOptions = (options: CardOptions): string =>
  JSON.stringify({ v: VERSION, accent: options.accent });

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
