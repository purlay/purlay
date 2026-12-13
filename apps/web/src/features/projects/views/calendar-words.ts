/**
 * What the Calendar says (D-406): its title, each day's and each chip's name for a screen reader, the moves' toasts. Days are
 * workspace days, formatted in UTC so the browser's zone never moves one (D-375). The timeline's words (`timeline-words.ts`)
 * do the rest: a day, a span, when an item is.
 */
import { monthStartOf, type CalendarEntry, type CalendarMode } from './calendar-model';
import { whenWords, spanWords, type TimelineWords } from './timeline-words';

const DAY_MS = 86_400_000;

/** The weekday's short name in the language, for a column's head. */
export const weekdayShortOf = (locale: string): ((day: number) => string) => {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  return (day) => format.format(new Date(day * DAY_MS));
};

/** The head of the screen's range: "December 2026", or "Week of Dec 7, 2026". */
export const calendarTitle = (
  words: TimelineWords,
  mode: CalendarMode,
  anchor: number,
  weekFirst: number,
): string =>
  mode === 'week'
    ? words.t('projects.calendar.weekOf', { date: words.dayLong(weekFirst) })
    : words.monthYear(monthStartOf(anchor));

/** A day's cell, named by its date, whether it is today, and how many items touch it. */
export const dayLabel = (
  words: TimelineWords,
  day: number,
  today: number,
  count: number,
): string => {
  const { t } = words;
  const items =
    count === 0 ? t('projects.calendar.noItems') : t('projects.calendar.itemCount', { count });
  return t(day === today ? 'projects.calendar.dayToday' : 'projects.calendar.day', {
    date: words.dayLong(day),
    items,
  });
};

/** A chip, named by its key and title, its status, when it is, how late it is. */
export const chipLabel = (
  words: TimelineWords,
  entry: CalendarEntry,
  key: string,
  status: string,
  late: number,
): string => {
  const named = words.t('projects.calendar.chip', {
    key,
    title: entry.item.title,
    status,
    when: whenWords(words, entry.span),
  });
  return late > 0 ? `${named}, ${words.t('projects.calendar.chipLate', { count: late })}` : named;
};

/** What a move says once the server took it: the days the item has now. */
export const movedWords = (
  words: TimelineWords,
  key: string,
  now: { readonly startsOn: string | null; readonly dueOn: string | null },
  asDay: (day: string) => number,
): string => {
  const { t } = words;
  if (now.startsOn !== null && now.dueOn !== null)
    return t('projects.calendar.moved', {
      key,
      when: spanWords(words, asDay(now.startsOn), asDay(now.dueOn)),
    });
  if (now.dueOn !== null)
    return t('projects.calendar.movedDue', { key, date: words.day(asDay(now.dueOn)) });
  if (now.startsOn !== null)
    return t('projects.calendar.movedStart', { key, date: words.day(asDay(now.startsOn)) });
  return key;
};
