/**
 * What a person chose on a Timeline view (D-398): its zoom and whether the No dates tray is open, kept per person, project and
 * view on this device (`purlay.projects.timeline.v1.<personId>.<projectId>.<viewId>`), no server involved, as the Board's card
 * options are. A saved view of kind timeline keeps its own; the standard Timeline tab its own. A store that cannot be read (a
 * private window) gives the default, and a choice made there lives for the page only.
 */
import { useCallback, useState } from 'react';
import type { ZoomId } from './timeline-model';

export interface TimelinePrefs {
  readonly zoom: ZoomId;
  /** Whether the tray is open; `null` until the person chooses, when the width decides. */
  readonly tray: boolean | null;
}

export const DEFAULT_TIMELINE_PREFS: TimelinePrefs = { zoom: 'week', tray: null };

const VERSION = 1;
const PREFIX = `purlay.projects.timeline.v${String(VERSION)}.`;
const ZOOM_IDS: readonly ZoomId[] = ['day', 'week', 'month', 'quarter'];

export const timelinePrefsKey = (personId: string, projectId: string, viewId: string): string =>
  `${PREFIX}${personId}.${projectId}.${viewId}`;

/** A kept value as prefs: what of it this build knows, the default for the rest. */
export const readTimelinePrefs = (kept: string | null): TimelinePrefs => {
  if (kept === null) return DEFAULT_TIMELINE_PREFS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(kept);
  } catch {
    return DEFAULT_TIMELINE_PREFS;
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_TIMELINE_PREFS;
  const record = parsed as Record<string, unknown>;
  if (record['v'] !== VERSION) return DEFAULT_TIMELINE_PREFS;
  const zoom = ZOOM_IDS.find((each) => each === record['zoom']) ?? DEFAULT_TIMELINE_PREFS.zoom;
  const tray = typeof record['tray'] === 'boolean' ? record['tray'] : DEFAULT_TIMELINE_PREFS.tray;
  return { zoom, tray };
};

export const writeTimelinePrefs = (key: string, prefs: TimelinePrefs): void => {
  try {
    localStorage.setItem(key, JSON.stringify({ v: VERSION, ...prefs }));
  } catch {
    // Storage refused: the choice lives for this page only.
  }
};

const readKept = (key: string): TimelinePrefs => {
  try {
    return readTimelinePrefs(localStorage.getItem(key));
  } catch {
    return DEFAULT_TIMELINE_PREFS;
  }
};

/** The prefs of one Timeline view and a way to change part of them, written as they change. */
export const useTimelinePrefs = (
  key: string,
): readonly [TimelinePrefs, (change: Partial<TimelinePrefs>) => void] => {
  const [prefs, setPrefs] = useState<{ readonly key: string; readonly prefs: TimelinePrefs }>(
    () => ({ key, prefs: readKept(key) }),
  );
  // Another view of the same screen (a saved Timeline after the standard one) reads its own.
  const current = prefs.key === key ? prefs.prefs : readKept(key);
  if (prefs.key !== key) setPrefs({ key, prefs: current });
  const change = useCallback(
    (next: Partial<TimelinePrefs>) => {
      setPrefs((was) => {
        const merged = { ...(was.key === key ? was.prefs : readKept(key)), ...next };
        writeTimelinePrefs(key, merged);
        return { key, prefs: merged };
      });
    },
    [key],
  );
  return [current, change] as const;
};
