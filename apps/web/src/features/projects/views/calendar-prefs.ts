/**
 * What a person chose on a Calendar view (D-406): month or week, whether items are drawn from their start to their due day, and
 * whether the No dates tray is open, kept per person, project and view on this device
 * (`purlay.projects.calendar.v1.<personId>.<projectId>.<viewId>`), no server involved, as the Timeline's zoom is. A store that
 * cannot be read (a private window) gives the default, and a choice made there lives for the page only.
 */
import { useCallback, useState } from 'react';
import type { CalendarMode } from './calendar-model';

export interface CalendarPrefs {
  readonly mode: CalendarMode;
  /** "Show spans": on at first, as the design draws it (D-397). */
  readonly spans: boolean;
  /** Whether the tray is open; `null` until the person chooses, when the width decides. */
  readonly tray: boolean | null;
}

export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = { mode: 'month', spans: true, tray: null };

const VERSION = 1;
const PREFIX = `purlay.projects.calendar.v${String(VERSION)}.`;

export const calendarPrefsKey = (personId: string, projectId: string, viewId: string): string =>
  `${PREFIX}${personId}.${projectId}.${viewId}`;

/** A kept value as prefs: what of it this build knows, the default for the rest. */
export const readCalendarPrefs = (kept: string | null): CalendarPrefs => {
  if (kept === null) return DEFAULT_CALENDAR_PREFS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(kept);
  } catch {
    return DEFAULT_CALENDAR_PREFS;
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_CALENDAR_PREFS;
  const record = parsed as Record<string, unknown>;
  if (record['v'] !== VERSION) return DEFAULT_CALENDAR_PREFS;
  return {
    mode:
      record['mode'] === 'week' || record['mode'] === 'month'
        ? record['mode']
        : DEFAULT_CALENDAR_PREFS.mode,
    spans: typeof record['spans'] === 'boolean' ? record['spans'] : DEFAULT_CALENDAR_PREFS.spans,
    tray: typeof record['tray'] === 'boolean' ? record['tray'] : DEFAULT_CALENDAR_PREFS.tray,
  };
};

export const writeCalendarPrefs = (key: string, prefs: CalendarPrefs): void => {
  try {
    localStorage.setItem(key, JSON.stringify({ v: VERSION, ...prefs }));
  } catch {
    // Storage refused: the choice lives for this page only.
  }
};

const readKept = (key: string): CalendarPrefs => {
  try {
    return readCalendarPrefs(localStorage.getItem(key));
  } catch {
    return DEFAULT_CALENDAR_PREFS;
  }
};

/** The prefs of one Calendar view and a way to change part of them, written as they change. */
export const useCalendarPrefs = (
  key: string,
): readonly [CalendarPrefs, (change: Partial<CalendarPrefs>) => void] => {
  const [prefs, setPrefs] = useState<{ readonly key: string; readonly prefs: CalendarPrefs }>(
    () => ({ key, prefs: readKept(key) }),
  );
  const current = prefs.key === key ? prefs.prefs : readKept(key);
  if (prefs.key !== key) setPrefs({ key, prefs: current });
  const change = useCallback(
    (next: Partial<CalendarPrefs>) => {
      setPrefs((was) => {
        const merged = { ...(was.key === key ? was.prefs : readKept(key)), ...next };
        writeCalendarPrefs(key, merged);
        return { key, prefs: merged };
      });
    },
    [key],
  );
  return [current, change] as const;
};
