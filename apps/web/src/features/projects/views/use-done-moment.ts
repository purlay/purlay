/**
 * When the moment of work done plays (`done-moment.ts`, D-468): for the person who made the work done, where they did it, once
 * the change is drawn there. Work made done anywhere else, by another person or by an answer that comes later, is not marked,
 * and a change taken back (a refusal, an Undo) ends the moment with it.
 */
import { useLayoutEffect, useRef } from 'react';
import type { ProjectStatus, SnapshotItem } from '@purlay/types';
import { momentPlaying } from '../../../ui/moment';
import { playDoneMoment, STATUS_PILL } from './done-moment';
import type { ProjectWork } from './project-views';

/** The row, the card or the pill an item is drawn on, where it is drawn now. */
export type DoneMomentPlace = (itemId: string) => HTMLElement | null | undefined;

export interface DoneMoment {
  /** Told of a status the person sets, before the change is shown. */
  readonly ask: (item: SnapshotItem, to: ProjectStatus) => void;
  /** Told that the change was not taken: what was asked and has not played does not play later. */
  readonly forget: (itemId: string) => void;
}

const isDone = (work: ProjectWork | null, statusId: string): boolean =>
  work?.project.statuses.find((status) => status.id === statusId)?.glyph === 'check';

export const useDoneMoment = (
  /** `null` until the project is read: no status is set before. */
  work: ProjectWork | null,
  placeOf: DoneMomentPlace | undefined,
): DoneMoment => {
  const asked = useRef<string | null>(null);
  const playing = useRef<{ readonly itemId: string; readonly end: () => void } | null>(null);
  const drawnDone = (itemId: string): boolean => {
    const item = work?.items.find((each) => each.id === itemId);
    return item !== undefined && isDone(work, item.statusId);
  };
  useLayoutEffect(() => {
    const now = playing.current;
    if (now !== null) {
      const over = !momentPlaying();
      if (over || !drawnDone(now.itemId)) playing.current = null;
      if (!over && playing.current === null) now.end();
    }
    const itemId = asked.current;
    if (itemId === null || !drawnDone(itemId)) return;
    const place = placeOf?.(itemId);
    // Its row can be drawn a render after the change is known; its pill says what it draws.
    const shown = place?.matches(STATUS_PILL) === true ? place : place?.querySelector(STATUS_PILL);
    if (shown != null && shown.getAttribute('data-status-pill') !== 'check') return;
    asked.current = null;
    // Drawn nowhere here: in a column that is hidden or folded, or out of the window.
    if (place?.isConnected !== true) return;
    playing.current = { itemId, end: playDoneMoment(place) };
  });
  return {
    ask: (item, to): void => {
      asked.current = to.glyph === 'check' && !isDone(work, item.statusId) ? item.id : null;
    },
    forget: (itemId): void => {
      if (asked.current === itemId) asked.current = null;
    },
  };
};
