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

/**
 * A day typed into the picker's field: as the field writes it, or day first with dots, the next such day when the year is
 * left out.
 * No day (`null`) for nothing typed; `'unreadable'` for anything that is not a day of the calendar (never moved to a near one).
 */
export const readTypedDay = (
  typed: string,
  today: string,
): { readonly day: string | null } | 'unreadable' => {
  const text = typed.trim();
  if (text === '') return { day: null };
  if (ISO.test(text)) return isDay(text) ? { day: text } : 'unreadable';
  const dotted = DOTTED.exec(text);
  if (dotted === null) return 'unreadable';
  const [, date = '', month = '', typedYear] = dotted;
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
