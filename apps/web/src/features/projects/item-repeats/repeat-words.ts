/**
 * An item that repeats, in words (D-521): how often, on which days next, and why it could not be made. One place for its window and
 * for the line on the item, in both languages.
 */
import { daysBetween, type ItemRepeatRule } from '@purlay/types';
import {
  knownRule,
  type ListedRepeat,
  type RepeatRead,
} from '../../../data/endpoints/projects-item-repeats';
import type { Locale, Translate } from '../../../i18n/types';
import { longDay } from '../health-words';
import { listed } from '../item-templates/template-words';

/** A day in full that a line never breaks within: "28 Aralık" is one word to who reads it. */
const wholeDay = (locale: Locale, day: string, withYear = false): string =>
  longDay(locale, day, withYear).replaceAll(' ', '\u00a0');

const WORKING_WEEK = '1,2,3,4,5';
const DAYS_OF_WEEK = 7;
const MONTHS_OF_YEAR = 12;
const HALF_A_YEAR = 183;
/** The first day of the month that some month does not have. */
const FIRST_MISSING_DAY = 29;
const LEAP_YEAR = 2028;
/** A Monday, for a weekday's name. */
const SOME_MONDAY = Date.UTC(2024, 0, 1);
const DAY_MS = 86_400_000;

/** A weekday's name (Monday is 1), whole or short, as the language writes it on its own. */
export const weekdayName = (
  locale: Locale,
  weekday: number,
  length: 'long' | 'short' = 'long',
): string =>
  new Intl.DateTimeFormat(locale, { weekday: length, timeZone: 'UTC' }).format(
    SOME_MONDAY + (weekday - 1) * DAY_MS,
  );

/** The weekdays within a sentence: Turkish writes them small there. */
const weekdaysWords = (locale: Locale, weekdays: readonly number[]): string =>
  listed(
    locale,
    weekdays.map((weekday) => {
      const name = weekdayName(locale, weekday);
      return locale === 'tr' ? name.toLocaleLowerCase('tr') : name;
    }),
  );

const ENGLISH_ENDINGS: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'st',
  two: 'nd',
  few: 'rd',
};
/** By the last word of the number as it is read: "yirmi bir" ends as "bir" does. A round ten is read by its own name. */
const TURKISH_ENDINGS: Readonly<Record<number, string>> = {
  1: 'inde',
  2: 'sinde',
  3: 'ünde',
  4: 'ünde',
  5: 'inde',
  6: 'sında',
  7: 'sinde',
  8: 'inde',
  9: 'unda',
  10: 'unda',
  20: 'sinde',
  30: 'unda',
};

/** "31st", and "31’inde": the day of the month as the sentence takes it. */
const dayOfMonthWords = (locale: Locale, day: number): string => {
  if (locale === 'tr') return `${String(day)}’${TURKISH_ENDINGS[day % 10 || day] ?? ''}`;
  const category = new Intl.PluralRules('en', { type: 'ordinal' }).select(day);
  return `${String(day)}${ENGLISH_ENDINGS[category] ?? 'th'}`;
};

const weekWords = (
  t: Translate,
  locale: Locale,
  { every, weekdays }: Extract<ItemRepeatRule, { readonly unit: 'week' }>,
): string => {
  const days = weekdays.toSorted((a, b) => a - b);
  if (days.length === DAYS_OF_WEEK)
    return every === 1
      ? t('projects.itemRepeats.everyDay')
      : t('projects.itemRepeats.weeksAll', { every });
  if (days.join() === WORKING_WEEK)
    return every === 1
      ? t('projects.itemRepeats.everyWeekday')
      : t('projects.itemRepeats.weeksWorking', { every });
  const named = { days: weekdaysWords(locale, days) };
  return every === 1
    ? t('projects.itemRepeats.weekly', named)
    : t('projects.itemRepeats.weeks', { ...named, every });
};

/** A day of a year's one month: the last it has where it has fewer. */
const yearWords = (t: Translate, locale: Locale, day: number, from: string): string => {
  const month = Number(from.slice(5, 7));
  const longest = new Date(Date.UTC(LEAP_YEAR, month, 0)).getUTCDate();
  const shortest = new Date(Date.UTC(LEAP_YEAR + 1, month, 0)).getUTCDate();
  const on = (date: number): string =>
    wholeDay(locale, `${String(LEAP_YEAR)}-${from.slice(5, 7)}-${String(date).padStart(2, '0')}`);
  return day > shortest && longest > shortest
    ? t('projects.itemRepeats.yearlyLeap', { day: on(longest), otherwise: on(shortest) })
    : t('projects.itemRepeats.yearly', { day: on(Math.min(day, longest)) });
};

const monthWords = (
  t: Translate,
  locale: Locale,
  { every, day }: Extract<ItemRepeatRule, { readonly unit: 'month' }>,
  from: string,
): string => {
  if (every === MONTHS_OF_YEAR) return yearWords(t, locale, day, from);
  const on = { day: dayOfMonthWords(locale, day) };
  const said =
    every === 1
      ? t('projects.itemRepeats.monthly', on)
      : t('projects.itemRepeats.months', { ...on, every });
  return day < FIRST_MISSING_DAY ? said : t('projects.itemRepeats.orLastDay', { said });
};

/** How often, in a sentence without its end; `from` is any day it falls on, or the day it is counted from: a year's names its month. */
export const rhythmWords = (
  t: Translate,
  locale: Locale,
  rule: ItemRepeatRule,
  from: string,
): string => {
  switch (rule.unit) {
    case 'day':
      return rule.every === 1
        ? t('projects.itemRepeats.everyDay')
        : t('projects.itemRepeats.days', { every: rule.every });
    case 'week':
      return weekWords(t, locale, rule);
    case 'month':
      return monthWords(t, locale, rule, from);
  }
};

/** A day in full, its year said only where it is half a year away or more: nearer, its month says which it is. */
export const namedDay = (locale: Locale, day: string, today: string): string =>
  wholeDay(locale, day, Math.abs(daysBetween(today, day)) >= HALF_A_YEAR);

/** A day it is made on. One that has passed is made as soon as it can be, which is today. */
export const dayWords = (t: Translate, locale: Locale, day: string, today: string): string =>
  day <= today ? t('projects.itemRepeats.today') : namedDay(locale, day, today);

/** The days that come, at least one. */
export const turnsWords = (
  t: Translate,
  locale: Locale,
  days: readonly string[],
  today: string,
): string => {
  const said = {
    days: listed(
      locale,
      days.map((day) => dayWords(t, locale, day, today)),
    ),
  };
  return days.length === 1
    ? t('projects.itemRepeats.next', said)
    : t('projects.itemRepeats.nextDays', said);
};

/** The one line on the item: how often, and when next, or that it is paused or over. */
export const lineWords = (
  t: Translate,
  locale: Locale,
  {
    rule,
    nextOn,
    pausedAt,
    occursOn,
  }: Pick<RepeatRead, 'rule' | 'nextOn' | 'pausedAt' | 'occursOn'>,
  today: string,
): string => {
  const known = knownRule(rule);
  const rhythm =
    known === null
      ? t('projects.itemRepeats.repeats')
      : rhythmWords(t, locale, known, nextOn ?? occursOn);
  if (pausedAt !== null) return t('projects.itemRepeats.line.paused', { rhythm });
  return nextOn === null
    ? t('projects.itemRepeats.line.ended', { rhythm })
    : t('projects.itemRepeats.line.next', { rhythm, day: dayWords(t, locale, nextOn, today) });
};

/** The line in the project's list of them: its last day too, which an item's own line is not told. */
export const listedWords = (
  t: Translate,
  locale: Locale,
  { endsOn, startsOn, ...repeat }: ListedRepeat,
  today: string,
): string => {
  const said = lineWords(t, locale, { ...repeat, occursOn: startsOn }, today);
  return endsOn === null
    ? said
    : t('projects.itemRepeats.line.until', { said, day: namedDay(locale, endsOn, today) });
};

const REFUSAL_WORDS = new Map([
  ['PROJECT_ITEMS_LIMIT', 'projects.itemRepeats.refusal.projectFull'],
  ['WORK_ITEMS_LIMIT', 'projects.itemRepeats.refusal.workspaceFull'],
  ['WIP_LIMIT_REACHED', 'projects.itemRepeats.refusal.statusFull'],
  ['VALIDATION_FAILED', 'projects.itemRepeats.refusal.noType'],
  ['ITEM_REPEAT_UNREADABLE', 'projects.itemRepeats.refusal.unreadable'],
  ['BUSY', 'projects.itemRepeats.refusal.busy'],
] as const);

/** Why it could not be made and what to do about it; a reason of a later release as any failure of ours. */
export const refusalWords = (t: Translate, reason: string): string =>
  t(
    (REFUSAL_WORDS as ReadonlyMap<string, PlainRefusal>).get(reason) ??
      'projects.itemRepeats.refusal.other',
  );
type PlainRefusal = Parameters<typeof REFUSAL_WORDS.set>[1];
