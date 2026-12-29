/**
 * The calendar of an item that repeats (D-521): on which days it is made. Pure, so that the worker that makes it and the screen
 * that says "next on 4 January" read the same days.
 *
 * - **Days, never hours.** A day is the workspace's (`dayInZone` of `zoneOfDays`), given and answered as `YYYY-MM-DD`: a day of 23
 *   or 25 hours is one day, and no clock is read here.
 * - **Every day is counted from the first one**, never from the last one made: the 31st of a short month is its last day, and the
 *   next long month has its 31st again.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient } from './models';
import { addDays, mondayOf } from './projects-dashboard';
import { daysBetween } from './projects-health';

/** The longest a rhythm waits between two turns: a year of days or of weeks, five years of months. */
const DAYS_BETWEEN_MAX = 365;
const WEEKS_BETWEEN_MAX = 52;
const MONTHS_BETWEEN_MAX = 60;

/** Every so many days. */
const DailyRule = /* @__PURE__ */ FromClient({
  unit: /* @__PURE__ */ Type.Literal('day'),
  every: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: DAYS_BETWEEN_MAX }),
});

/** Every so many weeks, on these days of the week: Monday is 1 and Sunday 7. */
const WeeklyRule = /* @__PURE__ */ FromClient({
  unit: /* @__PURE__ */ Type.Literal('week'),
  every: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: WEEKS_BETWEEN_MAX }),
  weekdays: /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Integer({ minimum: 1, maximum: 7 }), {
    minItems: 1,
    maxItems: 7,
    uniqueItems: true,
  }),
});

/** Every so many months (3 is each quarter, 12 each year), on this day of the month, or on its last where it has fewer. */
const MonthlyRule = /* @__PURE__ */ FromClient({
  unit: /* @__PURE__ */ Type.Literal('month'),
  every: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: MONTHS_BETWEEN_MAX }),
  day: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: 31 }),
});

/**
 * How often an item repeats, one shape for each `unit`, so that a mixture of two cannot be written. **More shapes will come:** a
 * client that is answered a `unit` it does not know says only that the item repeats, and offers no change of its rhythm.
 */
export const ItemRepeatRule = /* @__PURE__ */ Type.Union([DailyRule, WeeklyRule, MonthlyRule]);
export type ItemRepeatRule = Static<typeof ItemRepeatRule>;

/** A rule with the day it is counted from, which is its first turn's, and the last day it may fall on, if it ends. */
export interface ItemRepeatRhythm {
  readonly rule: ItemRepeatRule;
  readonly startsOn: string;
  readonly endsOn: string | null;
}

const DAYS_OF_WEEK = 7;
const MONTHS_OF_YEAR = 12;

/** The months since the year 0, for counting from one to another. */
const monthOf = (day: string): number =>
  Number(day.slice(0, 4)) * MONTHS_OF_YEAR + Number(day.slice(5, 7)) - 1;

/** The day of that number in a month, or the month's last where it has fewer. */
const dayOfMonth = (month: number, day: number): string => {
  const year = Math.floor(month / MONTHS_OF_YEAR);
  const lastDay = new Date(Date.UTC(year, (month % MONTHS_OF_YEAR) + 1, 0));
  lastDay.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return lastDay.toISOString().slice(0, 10);
};

/** The turn a day falls in: the first is 0, and one before the first is less. */
const turnOf = ({ rule, startsOn }: ItemRepeatRhythm, day: string): number => {
  switch (rule.unit) {
    case 'day':
      return Math.floor(daysBetween(startsOn, day) / rule.every);
    case 'week':
      return Math.floor(
        daysBetween(mondayOf(startsOn), mondayOf(day)) / (DAYS_OF_WEEK * rule.every),
      );
    case 'month':
      return Math.floor((monthOf(day) - monthOf(startsOn)) / rule.every);
  }
};

/** The days of a turn in their order, those before the first day and after the last among them. */
const daysOfTurn = ({ rule, startsOn }: ItemRepeatRhythm, turn: number): readonly string[] => {
  const periods = turn * rule.every;
  switch (rule.unit) {
    case 'day':
      return [addDays(startsOn, periods)];
    case 'week': {
      const monday = addDays(mondayOf(startsOn), periods * DAYS_OF_WEEK);
      return rule.weekdays.toSorted((a, b) => a - b).map((weekday) => addDays(monday, weekday - 1));
    }
    case 'month':
      return [dayOfMonth(monthOf(startsOn) + periods, rule.day)];
  }
};

/** Whether the rhythm has begun by a day and has not ended before it. */
const covers = ({ startsOn, endsOn }: ItemRepeatRhythm, day: string): boolean =>
  day >= startsOn && (endsOn === null || day <= endsOn);

/** The first day the rhythm falls on, from `day` on; `null` when it has ended by then. */
export const dayOnOrAfter = (rhythm: ItemRepeatRhythm, day: string): string | null => {
  const from = day < rhythm.startsOn ? rhythm.startsOn : day;
  const turn = turnOf(rhythm, from);
  // Its turn may be over by that day, and the next turn's first day is then the one.
  const next = [...daysOfTurn(rhythm, turn), ...daysOfTurn(rhythm, turn + 1)].find(
    (candidate) => candidate >= from,
  );
  return next !== undefined && covers(rhythm, next) ? next : null;
};

/** The last day the rhythm fell on, up to and with `day`; `null` when it had not come yet. */
export const dayOnOrBefore = (rhythm: ItemRepeatRhythm, day: string): string | null => {
  const until = rhythm.endsOn !== null && rhythm.endsOn < day ? rhythm.endsOn : day;
  const turn = turnOf(rhythm, until);
  const last = [...daysOfTurn(rhythm, turn - 1), ...daysOfTurn(rhythm, turn)].findLast(
    (candidate) => candidate <= until,
  );
  return last !== undefined && covers(rhythm, last) ? last : null;
};
