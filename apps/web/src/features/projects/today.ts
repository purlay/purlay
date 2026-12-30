/**
 * Today (design §6.4, D-375): what the overview and the overdue mark are judged against, sent as `today=YYYY-MM-DD`. It is the
 * day in the workspace's zone, the one the server records a project's changes on (else the viewer's own: their profile's zone,
 * else the browser's), and it turns at that zone's midnight, so the screen and the recorded week judge a project on one day.
 */
import { useEffect, useState } from 'react';
import type { QueryKey } from '@tanstack/react-query';
import type { Formatters } from '../../i18n/format';
import type { Clock } from '../../lib/clock';
import { useI18n } from '../../i18n/i18n-provider';
import { systemClock } from '../../system-clock';
import { useWorkspaceDays } from './workspace-days';

/** The day after a `YYYY-MM-DD` day, by the calendar. */
const nextDay = (day: string): string => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
};

/** The viewer's day now, and how long until it turns: to the first instant of the next day where they are. */
export const localToday = (
  format: Pick<Formatters, 'isoDay' | 'dayStart'>,
  clock: Clock = systemClock,
): { readonly day: string; readonly turnsInMs: number } => {
  const now = clock.now();
  const day = format.isoDay(now);
  return { day, turnsInMs: Date.parse(format.dayStart(nextDay(day))) - now.getTime() };
};

/** The day in a formatter's zone, drawn again when it turns there, and as the page is looked at again: a timer sleeps with the machine. */
const useDayIn = (format: Pick<Formatters, 'isoDay' | 'dayStart'>, clock: Clock): string => {
  const [today, setToday] = useState(() => localToday(format, clock));
  useEffect(() => {
    // A day may already have turned since the first draw, or the zone changed: read it again, then wait for the next.
    const current = localToday(format, clock);
    if (current.day !== today.day) {
      setToday(current);
      return;
    }
    const timer = setTimeout(
      (): void => {
        setToday(localToday(format, clock));
      },
      Math.max(current.turnsInMs, 0) + 1,
    );
    const lookAgain = (): void => {
      const now = localToday(format, clock);
      if (now.day !== today.day) setToday(now);
    };
    window.addEventListener('focus', lookAgain);
    document.addEventListener('visibilitychange', lookAgain);
    return (): void => {
      clearTimeout(timer);
      window.removeEventListener('focus', lookAgain);
      document.removeEventListener('visibilitychange', lookAgain);
    };
  }, [format, clock, today.day]);
  return today.day;
};

/** The workspace's day, drawn again when it turns at the midnight of its zone (`useWorkspaceDays`). */
export const useToday = (clock: Clock = systemClock): string =>
  useDayIn(useWorkspaceDays().format, clock);

/** The viewer's own day, which a moment is named by where it is told to them alone (today, tomorrow). */
export const useViewerDay = (): string => useDayIn(useI18n().format, systemClock);

/** A calendar day as a read's key carries it. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (part: unknown): part is string => typeof part === 'string' && DAY.test(part);

/** Whether two reads' keys differ in their days alone: the same read, asked on another day. */
export const onlyDayDiffers = (before: QueryKey, after: QueryKey): boolean =>
  before.length === after.length &&
  before.some((part, at) => part !== after[at]) &&
  before.every((part, at) => part === after[at] || (isDay(part) && isDay(after[at])));

/**
 * A read keyed on the day keeps the day before's answer on screen while the new day's is read (D-422): when the day turns
 * under a person, the screen is not drawn again from a skeleton, so a sheet open on it stays open and the keyboard keeps its
 * place. Only the day may have changed: another workspace's, zone's or list's answer is never shown for this one.
 */
export const keepAcrossDayTurn =
  (queryKey: QueryKey) =>
  <T>(
    previous: T | undefined,
    previousQuery: { readonly queryKey: QueryKey } | undefined,
  ): T | undefined =>
    previousQuery !== undefined && onlyDayDiffers(previousQuery.queryKey, queryKey)
      ? previous
      : undefined;
