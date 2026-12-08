/**
 * An item's estimate as a person types it and reads it (approved design, 2026-11-30: "6h", "1h 30m"; stored as minutes,
 * `estimateMinutes`, up to `ESTIMATE_MAX_MINUTES`). What the panel writes in either language reads back: "6h", "6 sa",
 * "1 sa 30 dk"; a bare number is hours, "1,5" and "1:30" an hour and a half.
 */
import { ESTIMATE_MAX_MINUTES } from '@purlay/types';
import type { Translate } from '../../i18n/types';

const HOURS = new Set(['h', 'hr', 'hrs', 'hour', 'hours', 'sa', 'saat']);
const MINUTES = new Set(['m', 'min', 'mins', 'minute', 'minutes', 'dk', 'dakika']);
/** A number and the unit after it, if any. */
const PART = /(\d+(?:\.\d+)?)\s*([^\d\s.]*)/gu;
const CLOCK = /^(\d+):([0-5]\d)$/u;

/** What was typed, read: minutes, `null` for nothing typed or zero (no estimate), or why it cannot be saved. */
export type ReadEstimate = number | null | 'unreadable' | 'tooLong';

const bounded = (minutes: number): ReadEstimate => {
  if (!Number.isInteger(minutes)) return 'unreadable';
  // Zero clears it as nothing typed does: an estimate of nothing would only read back as "0 min".
  if (minutes === 0) return null;
  return minutes > ESTIMATE_MAX_MINUTES ? 'tooLong' : minutes;
};

export const readEstimate = (typed: string): ReadEstimate => {
  const text = typed.trim().toLocaleLowerCase('tr').replace(/,/gu, '.');
  if (text === '') return null;
  const clock = CLOCK.exec(text);
  if (clock !== null) return bounded(Number(clock[1]) * 60 + Number(clock[2]));
  const parts = [...text.matchAll(PART)];
  // Every character must belong to a part: "6x" or "-2h" is not an estimate with something left over.
  if (
    parts.length === 0 ||
    parts.map((part) => part[0]).join('') !== text.replace(/\s+(?=\d)/gu, '')
  )
    return 'unreadable';
  const units = new Set<string>();
  let minutes = 0;
  for (const [, amount = '', unit = ''] of parts) {
    const kind =
      unit === '' && parts.length === 1
        ? 'h'
        : HOURS.has(unit)
          ? 'h'
          : MINUTES.has(unit)
            ? 'm'
            : null;
    if (kind === null || units.has(kind)) return 'unreadable';
    units.add(kind);
    // A part of a minute is rounded away only where hours made it: "1.33h" is 80 minutes, "0.3m" is nothing to save.
    minutes += kind === 'h' ? Math.round(Number(amount) * 60) : Number(amount);
  }
  return bounded(minutes);
};

/** Whole hours and the minutes left, as the panel words them. */
export const estimateParts = (
  minutes: number,
): { readonly hours: number; readonly minutes: number } => ({
  hours: Math.floor(minutes / 60),
  minutes: minutes % 60,
});

/** Minutes as the design writes them: 6h, 1h 30m, 45m. */
export const timeWords = (t: Translate, total: number): string => {
  const { hours, minutes: rest } = estimateParts(total);
  if (hours === 0) return t('projects.panel.minutes', { minutes: rest });
  return rest === 0
    ? t('projects.panel.hours', { hours })
    : t('projects.panel.hoursMinutes', { hours, minutes: rest });
};
