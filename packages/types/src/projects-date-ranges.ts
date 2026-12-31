/**
 * The days a range of a filter names (`DATE_RANGES`, D-542) on a given today: one reading for the due day, the start and the
 * project's own date fields. Today is the caller's to say (the workspace's day, D-375); a week runs Monday to Sunday.
 */
import { addDays, mondayOf } from './projects-dashboard';
import type { DateRange } from './projects-views';

/** The first and the last day kept, both as text that compares in the days' order. */
interface DaySpan {
  readonly from: string;
  readonly to: string;
}

const weekFrom = (monday: string): DaySpan => ({ from: monday, to: addDays(monday, 6) });

/** The days a range holds, worked out once for a pass over the items rather than for each of them. */
export const daysOfRange = (range: DateRange, today: string): DaySpan => {
  switch (range) {
    case 'past':
      return { from: '', to: addDays(today, -1) };
    case 'today':
      return { from: today, to: today };
    case 'this_week':
      return weekFrom(mondayOf(today));
    case 'next_week':
      return weekFrom(addDays(mondayOf(today), 7));
    case 'this_month': {
      const first = `${today.slice(0, 7)}-01`;
      // The day before the next month's first: a real day, for the database reads it as one (D-550).
      return { from: first, to: addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1) };
    }
  }
};

export const isWithin = (day: string, { from, to }: DaySpan): boolean => day >= from && day <= to;
