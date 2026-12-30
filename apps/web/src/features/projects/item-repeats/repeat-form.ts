/**
 * What the form of an item that repeats holds, pure (D-521): its fields as they are typed, the rule they make, what is wrong with
 * them, and the days that would come, worked out by the server's own rule (`daysToCome`) so that what is said before a save
 * is what the save gives.
 */
import {
  ITEM_REPEAT_EVERY_MAX,
  daysBetween,
  daysToCome,
  mondayOf,
  type ItemRepeatRule,
  type ItemRepeatStanding,
  type UpdateItemRepeatRequest,
} from '@purlay/types';

export type RepeatUnit = ItemRepeatRule['unit'];

/** The rhythm is one field: half of one person's and half of another's would be a rhythm nobody chose. */
interface RhythmFields {
  readonly unit: RepeatUnit;
  readonly every: string;
  readonly weekdays: readonly number[];
  readonly day: string;
}

export interface RepeatFields {
  readonly rhythm: RhythmFields;
  readonly endsOn: string | null;
}

export type RepeatField = 'every' | 'weekdays' | 'day';

/** A rhythm as it is asked for, before it has a first day. */
interface Asked {
  readonly rule: ItemRepeatRule;
  readonly endsOn: string | null;
}

/** A repeat as it is saved, as far as its next days hang on it. */
export interface Saved extends Asked {
  readonly startsOn: string;
  /** The day it has as its next; null while it is paused, and once it has ended. */
  readonly nextOn: string | null;
  /** The last day it was made on. */
  readonly madeOn: string | null;
}

const DAY_OF_MONTH_MAX = 31;
/** How many of the days that come are said: enough to see the rhythm. */
const DAYS_SAID = 3;

/** Monday is 1 and Sunday 7. */
const weekdayOf = (day: string): number => daysBetween(mondayOf(day), day) + 1;

export const fieldsOf = ({
  rule,
  startsOn,
  endsOn,
}: Pick<Saved, 'rule' | 'startsOn' | 'endsOn'>): RepeatFields => ({
  rhythm: {
    unit: rule.unit,
    every: String(rule.every),
    // What the other units would begin with, by the day it is counted from: the same however long the form is open.
    weekdays: rule.unit === 'week' ? rule.weekdays : [weekdayOf(startsOn)],
    day: String(rule.unit === 'month' ? rule.day : Number(startsOn.slice(-2))),
  },
  endsOn,
});

/** A new one: every week on the weekday it is. */
export const firstFields = (today: string): RepeatFields =>
  fieldsOf({
    rule: { unit: 'week', every: 1, weekdays: [weekdayOf(today)] },
    startsOn: today,
    endsOn: null,
  });

const wholeNumber = (typed: string, max: number): number | null => {
  const digits = typed.trim();
  if (!/^\d+$/.test(digits)) return null;
  const number = Number(digits);
  return number >= 1 && number <= max ? number : null;
};

export const ruleOf = ({ unit, every, weekdays, day }: RhythmFields): ItemRepeatRule | null => {
  const times = wholeNumber(every, ITEM_REPEAT_EVERY_MAX[unit]);
  if (times === null) return null;
  switch (unit) {
    case 'day':
      return { unit, every: times };
    case 'week':
      return weekdays.length === 0
        ? null
        : { unit, every: times, weekdays: weekdays.toSorted((a, b) => a - b) };
    case 'month': {
      const date = wholeNumber(day, DAY_OF_MONTH_MAX);
      return date === null ? null : { unit, every: times, day: date };
    }
  }
};

/** The fields that make no rule as they are, in the form's order. */
export const formProblems = ({
  rhythm: { unit, every, weekdays, day },
}: RepeatFields): readonly RepeatField[] => [
  ...(wholeNumber(every, ITEM_REPEAT_EVERY_MAX[unit]) === null ? (['every'] as const) : []),
  ...(unit === 'week' && weekdays.length === 0 ? (['weekdays'] as const) : []),
  ...(unit === 'month' && wholeNumber(day, DAY_OF_MONTH_MAX) === null ? (['day'] as const) : []),
];

const settled = (rule: ItemRepeatRule): ItemRepeatRule =>
  rule.unit === 'week' ? { ...rule, weekdays: rule.weekdays.toSorted((a, b) => a - b) } : rule;

export const sameRule = (one: ItemRepeatRule | null, other: ItemRepeatRule | null): boolean => {
  if (one === null || other === null) return one === other;
  const [a, b] = [settled(one), settled(other)];
  if (a.unit !== b.unit || a.every !== b.every) return false;
  if (a.unit === 'week' && b.unit === 'week') return a.weekdays.join() === b.weekdays.join();
  return a.unit !== 'month' || b.unit !== 'month' || a.day === b.day;
};

/** What a save sends: only what is another than what is saved. A rhythm that is none is not sent; the form says it first. */
export const changeOf = (
  fields: RepeatFields,
  saved: Pick<Saved, 'rule' | 'endsOn'>,
): Pick<UpdateItemRepeatRequest, 'rule' | 'endsOn'> => {
  const rule = ruleOf(fields.rhythm);
  return {
    ...(rule === null || sameRule(rule, saved.rule) ? {} : { rule }),
    ...(fields.endsOn === saved.endsOn ? {} : { endsOn: fields.endsOn }),
  };
};

/** Where it stands with what is asked for, as the server will have it: `saved` is what it replaces, or null for a new one. */
export const standingOf = (
  { rule, endsOn }: Asked,
  saved: Saved | null,
  today: string,
): ItemRepeatStanding => {
  // One set today has the item itself as today's.
  if (saved === null)
    return { rhythm: { rule, startsOn: today, endsOn }, dueOn: null, madeOn: today, today };
  const another = !sameRule(rule, saved.rule);
  return {
    rhythm: { rule, startsOn: another ? today : saved.startsOn, endsOn },
    dueOn: another ? null : saved.nextOn,
    madeOn: saved.madeOn,
    today,
  };
};

/** The next days of what is asked for. Empty when it would not come again. */
export const comingDays = (asked: Asked, saved: Saved | null, today: string): readonly string[] =>
  daysToCome(standingOf(asked, saved, today), DAYS_SAID);
