/**
 * What the Timeline says (D-398): the scale's labels, an item's days in words and each row's name for a screen reader. Days are
 * workspace days, formatted in UTC so a day is never moved by the browser's own zone (D-375).
 */
import type { Translate } from '../../../i18n/types';
import { dayName, weekdayOf, type Span, type Tier } from './timeline-model';

const DAY_MS = 86_400_000;
const MONTHS_IN_QUARTER = 3;
/** A day's label names its weekday from this width of a day on; narrower, its number alone. */
const WEEKDAY_FROM = 40;
/** A week's label names its month from this width of a day on. */
const WEEK_MONTH_FROM = 14;
/** A month's full name fits from this width of the month on. */
const MONTH_NAME_FROM = 64;

export interface TimelineWords {
  readonly t: Translate;
  /** "Dec 12" */
  readonly day: (number: number) => string;
  /** "Dec 1", whatever the year: a place that says the year elsewhere. */
  readonly monthDay: (number: number) => string;
  /** "Sat, Dec 12, 2026" */
  readonly dayLong: (number: number) => string;
  readonly monthLong: (number: number) => string;
  readonly monthShort: (number: number) => string;
  readonly monthYear: (number: number) => string;
  readonly year: (number: number) => string;
  readonly weekday: (number: number) => string;
  readonly number: (value: number) => string;
}

const asDate = (number: number): Date => new Date(number * DAY_MS);
const yearOf = (number: number): number => asDate(number).getUTCFullYear();

/**
 * The words of a language; given today, a day of another year is said with its year ("Jan 5, 2027"), so a row's name never
 * leaves which January it means to guessing.
 */
export const timelineWords = (locale: string, t: Translate, today?: number): TimelineWords => {
  const formatter = (options: Intl.DateTimeFormatOptions): ((number: number) => string) => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return (number) => format.format(asDate(number));
  };
  const weekdays = t('projects.timeline.weekdays').split(' ');
  const short = formatter({ month: 'short', day: 'numeric' });
  const withYear = formatter({ month: 'short', day: 'numeric', year: 'numeric' });
  const numbers = new Intl.NumberFormat(locale);
  return {
    t,
    day: (number) =>
      today === undefined || yearOf(number) === yearOf(today) ? short(number) : withYear(number),
    monthDay: short,
    dayLong: formatter({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
    monthLong: formatter({ month: 'long' }),
    monthShort: formatter({ month: 'short' }),
    monthYear: formatter({ month: 'long', year: 'numeric' }),
    year: formatter({ year: 'numeric' }),
    weekday: (number) => weekdays[weekdayOf(number)] ?? '',
    number: (value) => numbers.format(value),
  };
};

/** A label of the scale: the top line's months or years, the bottom line's days, weeks, months or quarters. */
export const tickLabel = (
  words: TimelineWords,
  line: 'top' | 'bottom',
  tier: Tier,
  day: number,
  days: number,
  perDay: number,
): string => {
  if (line === 'top')
    return tier === 'day' || tier === 'week' ? words.monthYear(day) : words.year(day);
  const dayOfMonth = words.number(Number(dayName(day).slice(8)));
  switch (tier) {
    case 'day':
      return perDay >= WEEKDAY_FROM ? `${words.weekday(day)} ${dayOfMonth}` : dayOfMonth;
    case 'week':
      return perDay >= WEEK_MONTH_FROM ? words.day(day) : dayOfMonth;
    case 'month':
      return days * perDay > MONTH_NAME_FROM ? words.monthLong(day) : words.monthShort(day);
    case 'quarter':
      return words.t('projects.timeline.quarterTick', {
        quarter: Math.floor(asDate(day).getUTCMonth() / MONTHS_IN_QUARTER) + 1,
      });
  }
};

/** The days a span covers, "Dec 1 – Dec 4", or the one day. */
export const spanWords = (words: TimelineWords, start: number, end: number): string =>
  start === end
    ? words.day(start)
    : words.t('projects.timeline.span', { start: words.day(start), end: words.day(end) });

/** What the chip over a held edge says (D-412): the days the bar would cover, and how many, "Dec 7 – Dec 14 · 8 days". */
export const resizeWords = (words: TimelineWords, start: number, end: number): string =>
  `${spanWords(words, start, end)} · ${words.t('projects.timeline.days', { count: end - start + 1 })}`;

/** When an item is, in a row's name: its days, its due day, its assumed start, or no dates. */
export const whenWords = (words: TimelineWords, span: Span | null): string => {
  const { t } = words;
  if (span === null) return t('projects.timeline.row.noDates');
  switch (span.kind) {
    case 'bar':
      return `${spanWords(words, span.start, span.end)}, ${t('projects.timeline.days', { count: span.end - span.start + 1 })}`;
    case 'milestone':
      return t('projects.timeline.row.dueOn', { date: words.day(span.end) });
    case 'assumed':
      return t('projects.timeline.row.assumed', {
        date: words.day(span.end),
        start: words.day(span.start),
      });
    case 'open':
      return t('projects.timeline.row.startsOn', { date: words.day(span.start) });
  }
};

/** What an item's links add to its row's name (D-403): the arrows are drawn and hidden from a screen reader, so the name says them. */
export interface RowMarks {
  /** What blocks it, each by its key; another project's item says so. */
  readonly blockedBy: readonly string[];
  /** The blockers it starts on the day of or before the end of. */
  readonly conflictsWith: readonly string[];
  readonly critical: boolean;
  /** Working days of slack drawn after it; 0 for none. */
  readonly slackDays: number;
}

/** An item's row, as a screen reader names it: key, title, status, when, its links, how late, and who has it. */
export const itemRowLabel = (
  words: TimelineWords,
  row: {
    readonly key: string;
    readonly title: string;
    readonly status: string;
    readonly span: Span | null;
    readonly late: number;
    readonly assignee: string | null;
    readonly marks?: RowMarks;
  },
): string => {
  const parts = [
    words.t('projects.timeline.row.item', {
      key: row.key,
      title: row.title,
      status: row.status,
      when: whenWords(words, row.span),
    }),
  ];
  const { marks } = row;
  if (marks !== undefined) {
    if (marks.blockedBy.length > 0)
      parts.push(words.t('projects.timeline.row.blockedBy', { names: marks.blockedBy.join(', ') }));
    if (marks.conflictsWith.length > 0)
      parts.push(
        words.t('projects.timeline.row.conflict', { names: marks.conflictsWith.join(', ') }),
      );
    if (marks.critical) parts.push(words.t('projects.timeline.row.critical'));
    if (marks.slackDays > 0)
      parts.push(words.t('projects.timeline.slack', { count: marks.slackDays }));
  }
  if (row.late > 0) parts.push(words.t('projects.timeline.late', { count: row.late }));
  if (row.assignee !== null) parts.push(row.assignee);
  return parts.join(', ');
};

/** A stage's row: its title, how much of its work is done, and the days that work spans. */
export const stageRowLabel = (
  words: TimelineWords,
  row: {
    readonly title: string;
    readonly done: number;
    readonly total: number;
    readonly start: number | null;
    readonly end: number | null;
  },
): string => {
  const named = words.t('projects.timeline.row.stage', {
    title: row.title,
    done: row.done,
    total: row.total,
  });
  return row.start === null || row.end === null
    ? named
    : `${named}, ${spanWords(words, row.start, row.end)}`;
};
