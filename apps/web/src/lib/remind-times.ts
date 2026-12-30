/**
 * The times "Remind me…" offers, on a message and on a work item, the check on a time a person types and how a time is said:
 * pure functions of the clock and the viewer's time zone, which `Formatters` carries (`i18n/format.ts`). "Tomorrow at 09:00" is the
 * viewer's wall clock, so a clock change between now and then moves the hours, not the 09:00.
 */
import { SCHEDULE_AHEAD_MAX_DAYS } from '@purlay/types';
import type { Formatters } from '../i18n/format';
import type { Translate } from '../i18n/types';
import { dayAfter, DAY_MS, HOUR_MS, MINUTE_MS, weekdayOf } from './time';

export type Zone = Pick<Formatters, 'isoDay' | 'inputValue' | 'instantOf'>;

const MORNING = '09:00';
const MONDAY = 1;

/**
 * How far ahead a typed reminder may be: the API's window (`SCHEDULE_AHEAD_MIN_MS` to
 * `SCHEDULE_AHEAD_MAX_DAYS`) narrowed by a minute at each end, so a time the field accepts is
 * still inside the window when the request arrives. The floor is a whole minute because the field has no seconds.
 */
const AHEAD_MIN_MS = MINUTE_MS;
const AHEAD_MAX_MS = SCHEDULE_AHEAD_MAX_DAYS * DAY_MS - MINUTE_MS;

type PresetId = 'in20m' | 'in1h' | 'in3h' | 'tomorrow' | 'monday';

export interface Preset {
  readonly id: PresetId;
  /** The instant, as the API's UTC timestamp. */
  readonly at: string;
}

/** The wall clock `HH:mm` on a calendar day, as an instant; the day is always real, so never null. */
export const morningOf = (day: string, zone: Zone): string => {
  const at = zone.instantOf(`${day}T${MORNING}`);
  if (at === null) throw new Error(`no ${MORNING} on ${day}`);
  return at;
};

/** Tomorrow and the next Monday, in the morning; on a Sunday they are one moment. */
export const morningsAhead = (
  now: Date,
  zone: Zone,
): readonly (Preset & { readonly id: 'tomorrow' | 'monday' })[] => {
  const today = zone.isoDay(now);
  // Sunday is 0: the Monday after it is one day on, and after a Monday itself, seven.
  const toMonday = (MONDAY + 7 - weekdayOf(today)) % 7 || 7;
  return [
    { id: 'tomorrow', at: morningOf(dayAfter(today, 1), zone) },
    { id: 'monday', at: morningOf(dayAfter(today, toMonday), zone) },
  ];
};

export const reminderPresets = (now: Date, zone: Zone): readonly Preset[] => {
  const after = (ms: number): string => new Date(now.getTime() + ms).toISOString();
  return [
    { id: 'in20m', at: after(20 * MINUTE_MS) },
    { id: 'in1h', at: after(HOUR_MS) },
    { id: 'in3h', at: after(3 * HOUR_MS) },
    ...morningsAhead(now, zone),
  ];
};

/**
 * What a date-and-time input may hold: a minute ahead, rounded up to a whole minute so the first
 * choice is far enough, and a year at most, rounded down so the last one is not too far.
 */
export const reminderBounds = (
  now: Date,
  zone: Pick<Formatters, 'inputValue'>,
): { readonly min: string; readonly max: string } => ({
  min: zone.inputValue(new Date(Math.ceil((now.getTime() + AHEAD_MIN_MS) / MINUTE_MS) * MINUTE_MS)),
  max: zone.inputValue(new Date(now.getTime() + AHEAD_MAX_MS)),
});

export type ReminderCheck =
  | { readonly ok: true; readonly at: string }
  | { readonly ok: false; readonly reason: 'missing' | 'past' | 'far' };

/** A typed time as the instant it names, or why it will not do — said on the field, not by the server. */
export const validateReminder = (typed: string, now: Date, zone: Zone): ReminderCheck => {
  const at = zone.instantOf(typed);
  if (at === null) return { ok: false, reason: 'missing' };
  const ahead = new Date(at).getTime() - now.getTime();
  if (ahead < AHEAD_MIN_MS) return { ok: false, reason: 'past' };
  if (ahead > AHEAD_MAX_MS) return { ok: false, reason: 'far' };
  return { ok: true, at };
};

/** A time in words: today or tomorrow with the hour, any other day by its date. */
export const describeWhen = (at: Date, now: Date, format: Formatters, t: Translate): string => {
  const time = format.inputValue(at).slice(-5);
  const day = format.isoDay(at);
  const today = format.isoDay(now);
  if (day === today) return t('scheduled.when.today', { time });
  if (day === dayAfter(today, 1)) return t('scheduled.when.tomorrow', { time });
  const named = format.day(at, now, {
    today: t('message.today'),
    yesterday: t('message.yesterday'),
  });
  return t('scheduled.when.on', { day: named, time });
};
