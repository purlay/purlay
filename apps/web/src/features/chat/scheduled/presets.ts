/**
 * The times "Send later" offers; how a time is said is the reminders' too (`lib/remind-times.ts`).
 *
 * Every time here is a wall-clock time in the viewer's zone, turned into an instant by the formatters
 * (`instantOf`), which know the zone's clock changes. The calendar helpers are the reminders' (the same
 * viewer's wall clock); what is Send later's own is which times it offers. Pure: the caller passes `now`.
 */
import { dayAfter, HOUR_MS, weekdayOf } from '../../../lib/time';
import { morningOf, type Zone } from '../../../lib/remind-times';

const SUNDAY = 0;
const MONDAY = 1;
const DAYS_IN_WEEK = 7;

export type PresetId = 'hour' | 'tomorrow' | 'monday';

export interface SchedulePreset {
  readonly id: PresetId;
  readonly at: Date;
}

/**
 * An hour from now, tomorrow morning and the next Monday morning. Monday is left out on a Sunday,
 * when it is tomorrow, and on a Monday, when "Monday" would read as today.
 */
export const schedulePresets = (now: Date, zone: Zone): readonly SchedulePreset[] => {
  const today = zone.isoDay(now);
  const presets: SchedulePreset[] = [
    { id: 'hour', at: new Date(now.getTime() + HOUR_MS) },
    { id: 'tomorrow', at: new Date(morningOf(dayAfter(today, 1), zone)) },
  ];
  const weekday = weekdayOf(today);
  if (weekday !== SUNDAY && weekday !== MONDAY) {
    const untilMonday = DAYS_IN_WEEK + MONDAY - weekday;
    presets.push({ id: 'monday', at: new Date(morningOf(dayAfter(today, untilMonday), zone)) });
  }
  return presets;
};
