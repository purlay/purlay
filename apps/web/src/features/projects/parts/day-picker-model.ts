/**
 * The day picker's arithmetic (`day-picker.tsx`), on calendar days written `YYYY-MM-DD` as `ui/calendar-month.ts` does them.
 * Weeks run Monday to Sunday (design §6.17): the workspace has no week start of its own.
 */
import { addDays, addMonths, isDay } from '../../../ui/calendar-month';

/** Days from Monday: 0 for a Monday, 6 for a Sunday. */
const fromMonday = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The quick choices' days: today, tomorrow, and next week's Monday. */
export const quickDays = (
  today: string,
): { readonly today: string; readonly tomorrow: string; readonly nextWeek: string } => ({
  today,
  tomorrow: addDays(today, 1),
  nextWeek: addDays(today, 7 - fromMonday(today)),
});

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Day first, with dots, as most of the world writes it (24.12.2026, 24.12): never ambiguous with a month first. */
const DOTTED = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/;
/** A month by its name, after the day (24 Dec, 24 Aralık 2026) or before it (Dec 24, January 5, 2028). */
const NAME_AFTER = /^(\d{1,2})\.?\s+(\p{L}+)\.?(?:,?\s+(\d{4}))?$/u;
const NAME_BEFORE = /^(\p{L}+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/u;
/** Fewer letters than this name no one month in a language (Ju is June or July). */
const SHORTEST_MONTH_NAME = 3;

/**
 * A word as letters only, for matching a month: lower case, marks dropped and the dotless and dotted i made one, so a month
 * typed without its language's letters (Subat, EKIM, Agustos) or in capitals (NİSAN, ARALIK) is still the month.
 */
const folded = (word: string, locale: string): string =>
  word.toLocaleLowerCase(locale).normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

/** The twelve month names in a language, folded as a typed word is. */
const monthNamesIn = (locale: string): readonly string[] => {
  const name = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  return Array.from({ length: 12 }, (_, at) =>
    folded(name.format(new Date(Date.UTC(2026, at, 1))), locale),
  );
};

/**
 * The month (1–12) a typed word names, in the person's language or in English (a date pasted from an English mail): the
 * word is the start of one month's name, at least three letters; a word that starts two months' names names none.
 */
const monthNamed = (word: string, locale: string): number | null => {
  const found = new Set<number>();
  for (const language of new Set([locale, 'en'])) {
    const typed = folded(word, language);
    if (typed.length < SHORTEST_MONTH_NAME) continue;
    monthNamesIn(language).forEach((name, at) => {
      if (name.startsWith(typed)) found.add(at + 1);
    });
  }
  return found.size === 1 ? ([...found][0] ?? null) : null;
};

/** The day, month and year (if any) of a typed day, as text, or nothing when it is written in no way the field reads. */
const partsOf = (
  text: string,
  locale: string,
): { readonly date: string; readonly month: string; readonly year: string | undefined } | null => {
  const dotted = DOTTED.exec(text);
  if (dotted !== null) return { date: dotted[1] ?? '', month: dotted[2] ?? '', year: dotted[3] };
  const after = NAME_AFTER.exec(text);
  const before = after === null ? NAME_BEFORE.exec(text) : null;
  const [date, word] =
    after !== null ? [after[1], after[2]] : before !== null ? [before[2], before[1]] : [];
  const month = word === undefined ? null : monthNamed(word, locale);
  if (date === undefined || month === null) return null;
  return { date, month: String(month), year: (after ?? before)?.[3] };
};

/**
 * A day typed into the picker's field: as the field writes it, day first with dots, or with its month named (in the
 * person's language or English), the next such day when the year is left out.
 * No day (`null`) for nothing typed; `'unreadable'` for anything that is not a day of the calendar (never moved to a near one).
 */
export const readTypedDay = (
  typed: string,
  today: string,
  locale = 'en',
): { readonly day: string | null } | 'unreadable' => {
  const text = typed.trim();
  if (text === '') return { day: null };
  if (ISO.test(text)) return isDay(text) ? { day: text } : 'unreadable';
  const parts = partsOf(text, locale);
  if (parts === null) return 'unreadable';
  const { date, month, year: typedYear } = parts;
  const dayIn = (year: string): string =>
    `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
  const thisYear = today.slice(0, 4);
  // Without its year, the next such day: typed on December 8, 5.1 is the coming January, not the one gone.
  const year = typedYear ?? (dayIn(thisYear) < today ? String(Number(thisYear) + 1) : thisYear);
  const day = dayIn(year);
  return isDay(day) ? { day } : 'unreadable';
};

/** Where a key moves the focused day: a day, a week, a month (a year with Shift), the week's Monday or Sunday; else nowhere. */
export const dayAfterKey = (key: string, day: string, shift: boolean): string | null => {
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1);
    case 'ArrowRight':
      return addDays(day, 1);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'PageUp':
      return addMonths(day, shift ? -12 : -1);
    case 'PageDown':
      return addMonths(day, shift ? 12 : 1);
    case 'Home':
      return addDays(day, -fromMonday(day));
    case 'End':
      return addDays(day, 6 - fromMonday(day));
    default:
      return null;
  }
};

/** Where a day stands in the start-to-due range: one of its ends, between them, or outside it (a range needs two days). */
export const rangePart = (
  day: string,
  from: string | null,
  to: string | null,
): 'start' | 'end' | 'between' | null => {
  if (from === null || to === null || from >= to) return null;
  if (day === from) return 'start';
  if (day === to) return 'end';
  return day > from && day < to ? 'between' : null;
};
