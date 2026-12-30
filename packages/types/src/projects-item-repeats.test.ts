import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  dayOnOrAfter,
  dayOnOrBefore,
  daysToCome,
  isSameRule,
  ItemRepeatRule,
  nextDayOf,
  settledRule,
  type ItemRepeatRhythm,
} from './projects-item-repeats';
import { dayInZone } from './time-zone';

describe('a rule', () => {
  test('is kept with the days of its week in their order', () => {
    expect(settledRule({ unit: 'week', every: 2, weekdays: [5, 1, 3] })).toEqual({
      unit: 'week',
      every: 2,
      weekdays: [1, 3, 5],
    });
    const monthly: ItemRepeatRule = { unit: 'month', every: 1, day: 31 };
    expect(settledRule(monthly)).toEqual(monthly);
  });

  test('is the same rhythm however its days were given, and another by any one part', () => {
    const weekly: ItemRepeatRule = { unit: 'week', every: 1, weekdays: [1, 5] };
    const monthly: ItemRepeatRule = { unit: 'month', every: 1, day: 31 };
    const backwards: ItemRepeatRule = { ...weekly, weekdays: [5, 1] };
    expect(isSameRule(weekly, backwards)).toBe(true);
    expect(isSameRule(backwards, weekly)).toBe(true);
    expect(isSameRule(monthly, { ...monthly })).toBe(true);
    expect(isSameRule({ unit: 'day', every: 1 }, { unit: 'day', every: 1 })).toBe(true);
    for (const other of [
      { ...weekly, weekdays: [1] },
      { ...weekly, every: 2 },
      { unit: 'day', every: 1 },
      monthly,
    ] as const satisfies readonly ItemRepeatRule[])
      expect(isSameRule(weekly, other)).toBe(false);
    expect(isSameRule(monthly, { ...monthly, day: 30 })).toBe(false);
  });
});

const rhythm = (
  rule: ItemRepeatRule,
  startsOn: string,
  endsOn: string | null = null,
): ItemRepeatRhythm => ({ rule, startsOn, endsOn });

/** The first `count` days of a rhythm, each asked for from the day after the one before it. */
const firstDays = (of: ItemRepeatRhythm, count: number): (string | null)[] => {
  const days: (string | null)[] = [];
  let from = of.startsOn;
  while (days.length < count) {
    const day = dayOnOrAfter(of, from);
    days.push(day);
    if (day === null) break;
    from = nextDay(day);
  }
  return days;
};

/**
 * A calendar written out by hand, which the code under test shares nothing with: no `Date`, the leap rule in words, and the days
 * of the week counted on from a day known to be a Monday.
 */
interface CalendarDay {
  readonly name: string;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  /** Monday is 1. */
  readonly weekday: number;
  readonly isMonthsLast: boolean;
}

const isLeap = (year: number): boolean => year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
const lengthOf = (year: number, month: number): number =>
  month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
const named = (year: number, month: number, day: number): string =>
  `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** Every day from Monday 1 January 2024 to the end of 2036: four leap days among them. */
const writtenOut = (): readonly CalendarDay[] => {
  const days: CalendarDay[] = [];
  for (let year = 2024; year <= 2036; year += 1)
    for (let month = 1; month <= 12; month += 1)
      for (let day = 1; day <= lengthOf(year, month); day += 1)
        days.push({
          name: named(year, month, day),
          year,
          month,
          day,
          weekday: (days.length % 7) + 1,
          isMonthsLast: day === lengthOf(year, month),
        });
  return days;
};
const CALENDAR = writtenOut();
const PLACE = new Map(CALENDAR.map(({ name }, at) => [name, at]));
const placeOf = (day: string): number => {
  const at = PLACE.get(day);
  if (at === undefined) throw new Error(`${day} is not in the calendar`);
  return at;
};
const nextDay = (day: string): string => CALENDAR[placeOf(day) + 1]?.name ?? 'past the calendar';

/** The rhythm's days, each day of the calendar asked in turn whether it is one. */
const walked = ({ rule, startsOn, endsOn }: ItemRepeatRhythm): string[] => {
  const start = CALENDAR[placeOf(startsOn)];
  if (start === undefined) throw new Error('no first day');
  let mondaysPassed = 0;
  let monthsPassed = 0;
  const days: string[] = [];
  for (const [passed, day] of CALENDAR.slice(placeOf(startsOn)).entries()) {
    if (passed > 0 && day.weekday === 1) mondaysPassed += 1;
    if (passed > 0 && day.day === 1) monthsPassed += 1;
    if (endsOn !== null && day.name === nextDay(endsOn)) break;
    const falls =
      rule.unit === 'day'
        ? passed % rule.every === 0
        : rule.unit === 'week'
          ? mondaysPassed % rule.every === 0 && rule.weekdays.includes(day.weekday)
          : monthsPassed % rule.every === 0 &&
            (day.day === rule.day || (day.isMonthsLast && day.day < rule.day));
    if (falls) days.push(day.name);
  }
  return days;
};

describe('the rule of an item that repeats (D-521)', () => {
  test.each<[string, unknown]>([
    ['every day', { unit: 'day', every: 1 }],
    ['every working day', { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] }],
    ['each quarter on its last day', { unit: 'month', every: 3, day: 31 }],
    ['the longest of each', { unit: 'month', every: 60, day: 1 }],
  ])('takes %s', (_, rule) => {
    expect(Value.Check(ItemRepeatRule, rule)).toBe(true);
  });

  test.each<[string, unknown]>([
    ['a unit it does not know', { unit: 'hour', every: 1 }],
    ['a shape of two units', { unit: 'day', every: 1, weekdays: [1] }],
    ['a week on no day', { unit: 'week', every: 1, weekdays: [] }],
    ['a week without its days', { unit: 'week', every: 1 }],
    ['a day of the week twice', { unit: 'week', every: 1, weekdays: [1, 1] }],
    ['an eighth day of the week', { unit: 'week', every: 1, weekdays: [8] }],
    ['Sunday as the day before Monday', { unit: 'week', every: 1, weekdays: [0] }],
    ['a month without its day', { unit: 'month', every: 1 }],
    ['the 32nd', { unit: 'month', every: 1, day: 32 }],
    ['no days between', { unit: 'day', every: 0 }],
    ['a day and a half', { unit: 'day', every: 1.5 }],
    ['more than a year of days', { unit: 'day', every: 366 }],
    ['more than a year of weeks', { unit: 'week', every: 53, weekdays: [1] }],
    ['more than five years', { unit: 'month', every: 61, day: 1 }],
  ])('refuses %s', (_, rule) => {
    expect(Value.Check(ItemRepeatRule, rule)).toBe(false);
  });
});

describe('the days of an item that repeats (D-521)', () => {
  test.each<[string, ItemRepeatRhythm, (string | null)[]]>([
    [
      'the 31st is the last day of a short month, and the 31st again after it',
      rhythm({ unit: 'month', every: 1, day: 31 }, '2027-01-31'),
      ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'],
    ],
    [
      'the 30th is the last of February, and of no other month',
      rhythm({ unit: 'month', every: 1, day: 30 }, '2028-01-30'),
      ['2028-01-30', '2028-02-29', '2028-03-30'],
    ],
    [
      '29 February each year is the 28th in other years, and the 29th in the next leap year',
      rhythm({ unit: 'month', every: 12, day: 29 }, '2028-02-29'),
      ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'],
    ],
    [
      'each quarter from the month it was set in',
      rhythm({ unit: 'month', every: 3, day: 15 }, '2026-11-20'),
      ['2027-02-15', '2027-05-15', '2027-08-15'],
    ],
    [
      'every second Monday keeps its weeks over a year of 53',
      rhythm({ unit: 'week', every: 2, weekdays: [1] }, '2026-12-14'),
      ['2026-12-14', '2026-12-28', '2027-01-11', '2027-01-25'],
    ],
    [
      'every second week set on a Thursday takes that week’s Friday and not its Monday, in whatever order the days are given',
      rhythm({ unit: 'week', every: 2, weekdays: [5, 1] }, '2026-12-31'),
      ['2027-01-01', '2027-01-11', '2027-01-15', '2027-01-25'],
    ],
    [
      'five working days skip the weekend',
      rhythm({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] }, '2027-01-07'),
      ['2027-01-07', '2027-01-08', '2027-01-11', '2027-01-12'],
    ],
    [
      'every tenth day over the end of a leap February',
      rhythm({ unit: 'day', every: 10 }, '2028-02-20'),
      ['2028-02-20', '2028-03-01', '2028-03-11'],
    ],
    [
      'the last day it may fall on is one of them, and nothing after it',
      rhythm({ unit: 'day', every: 7 }, '2027-01-04', '2027-01-18'),
      ['2027-01-04', '2027-01-11', '2027-01-18', null],
    ],
    [
      'one that ends before it falls on any day has none',
      rhythm({ unit: 'month', every: 1, day: 15 }, '2027-01-20', '2027-02-14'),
      [null],
    ],
    [
      'one that ends before it starts has none',
      rhythm({ unit: 'day', every: 1 }, '2027-01-20', '2027-01-19'),
      [null],
    ],
  ])('%s', (_, of, days) => {
    expect(firstDays(of, days.length)).toEqual(days);
  });

  test('after a standstill the last day it fell on is found, and none before its first or after its end', () => {
    const report = rhythm({ unit: 'week', every: 1, weekdays: [1, 4] }, '2027-01-06', '2027-02-01');
    expect(dayOnOrBefore(report, '2027-01-20')).toBe('2027-01-18');
    expect(dayOnOrBefore(report, '2027-01-18')).toBe('2027-01-18');
    expect(dayOnOrBefore(report, '2027-01-06')).toBeNull();
    expect(dayOnOrBefore(report, '2026-01-06')).toBeNull();
    expect(dayOnOrBefore(report, '2030-01-01')).toBe('2027-02-01');
    // Its Monday is in its first turn and before its first day.
    expect(dayOnOrAfter(report, '2020-01-01')).toBe('2027-01-07');
  });

  /** Rules and first days that meet the edges there are: long and short turns, each end of a month, a leap day, each weekday. */
  const RULES: readonly ItemRepeatRule[] = [
    ...[1, 2, 7, 30, 365].map((every) => ({ unit: 'day' as const, every })),
    ...[1, 2, 3, 52].flatMap((every) =>
      [[1], [7], [3, 6], [1, 2, 3, 4, 5], [7, 1]].map((weekdays) => ({
        unit: 'week' as const,
        every,
        weekdays,
      })),
    ),
    ...[1, 2, 3, 12, 60].flatMap((every) =>
      [1, 28, 29, 30, 31].map((day) => ({ unit: 'month' as const, every, day })),
    ),
  ];
  const STARTS = [
    '2024-01-31',
    '2024-02-29',
    '2024-12-30',
    '2025-02-28',
    '2025-06-01',
    '2025-12-31',
  ];

  /** What is wrong with the answers for these days, against the days the walk found. */
  const wrongOf = (of: ItemRepeatRhythm, asked: readonly CalendarDay[]): string[] => {
    const days = walked(of);
    const wrong: string[] = [];
    let passed = 0;
    for (const { name } of asked) {
      while ((days[passed] ?? '9') < name) passed += 1;
      const after = days[passed] ?? null;
      const before = (after === name ? after : days[passed - 1]) ?? null;
      // Past the calendar's end the walk finds none, which says nothing of a rhythm without an end.
      if ((after !== null || of.endsOn !== null) && dayOnOrAfter(of, name) !== after)
        wrong.push(`after ${name}`);
      if (dayOnOrBefore(of, name) !== before) wrong.push(`before ${name}`);
    }
    return wrong;
  };

  test.each(STARTS)(
    'set on %s, every rule falls on the days a walk of ten years finds, asked forwards and backwards',
    (startsOn) => {
      const first = placeOf(startsOn);
      // Each day of the first year and a half, then every eleventh, which meets every weekday and day of the month in time.
      const asked = CALENDAR.slice(first, first + 3653).filter(
        (_, at) => at < 550 || at % 11 === 0,
      );
      const last = first + 400;
      const aroundTheEnd = CALENDAR.slice(last - 35, last + 35);
      for (const rule of RULES) {
        const open = rhythm(rule, startsOn);
        const ended = { ...open, endsOn: CALENDAR[last]?.name ?? null };
        const wrong = [...wrongOf(open, asked), ...wrongOf(ended, aroundTheEnd)].slice(0, 3);
        expect({ rule, wrong }).toEqual({ rule, wrong: [] });
      }
    },
  );
});

describe('a day of the rhythm is the workspace’s day (D-521)', () => {
  const HOUR_MS = 3_600_000;

  /** Each zone’s offset from UTC in hours over the days asked, by hand. Days that are past: a zone's rules for the years to come may still change. */
  const ZONES: readonly {
    readonly zone: string;
    readonly what: string;
    readonly from: string;
    readonly hours: number;
    readonly offsets: readonly { readonly until: string; readonly offset: number }[];
  }[] = [
    {
      zone: 'America/New_York',
      what: 'a day of 23 hours',
      from: '2025-03-07T00:00:00Z',
      hours: 120,
      offsets: [
        { until: '2025-03-09T07:00:00Z', offset: -5 },
        { until: '2025-04-01T00:00:00Z', offset: -4 },
      ],
    },
    {
      zone: 'America/New_York',
      what: 'a day of 25 hours',
      from: '2025-10-31T00:00:00Z',
      hours: 120,
      offsets: [
        { until: '2025-11-02T06:00:00Z', offset: -4 },
        { until: '2025-12-01T00:00:00Z', offset: -5 },
      ],
    },
    {
      zone: 'America/Havana',
      what: 'a day that has no midnight',
      from: '2024-03-08T00:00:00Z',
      hours: 120,
      offsets: [
        { until: '2024-03-10T05:00:00Z', offset: -5 },
        { until: '2024-04-01T00:00:00Z', offset: -4 },
      ],
    },
    {
      zone: 'Europe/Istanbul',
      what: 'no change of the clocks',
      from: '2025-03-28T00:00:00Z',
      hours: 120,
      offsets: [{ until: '2025-05-01T00:00:00Z', offset: 3 }],
    },
    {
      zone: 'Pacific/Kiritimati',
      what: 'fourteen hours ahead',
      from: '2024-12-30T00:00:00Z',
      hours: 72,
      offsets: [{ until: '2025-01-04T00:00:00Z', offset: 14 }],
    },
  ];

  test.each(ZONES)(
    'in $zone, over $what, a day is due from its first hour, once',
    ({ zone, from, hours, offsets }) => {
      const daily = rhythm({ unit: 'day', every: 1 }, '2024-01-01');
      const seen: string[] = [];
      const expected: string[] = [];
      for (let hour = 0; hour < hours; hour += 1) {
        const instant = Date.parse(from) + hour * HOUR_MS;
        const offset = offsets.find(({ until }) => instant < Date.parse(until))?.offset ?? NaN;
        const wall = new Date(instant + offset * HOUR_MS).toISOString().slice(0, 10);
        if (expected.at(-1) !== wall) expected.push(wall);
        // As the worker asks each minute: what is due by now, unless it was made.
        const due = dayOnOrBefore(daily, dayInZone(zone, instant));
        if (due !== null && seen.at(-1) !== due) {
          expect(due).toBe(wall);
          seen.push(due);
        }
      }
      expect(seen).toEqual(expected);
      expect(new Set(seen).size).toBe(seen.length);
    },
  );

  test('a workspace whose zone moves back a day waits, and one that moves on misses nothing', () => {
    const weekly = rhythm({ unit: 'week', every: 1, weekdays: [1] }, '2027-01-04');
    // Sunday evening in New York is Monday in Istanbul.
    const instant = '2027-01-10T23:00:00Z';
    expect(dayOnOrBefore(weekly, dayInZone('Europe/Istanbul', instant))).toBe('2027-01-11');
    expect(dayOnOrBefore(weekly, dayInZone('America/New_York', instant))).toBe('2027-01-04');
  });
});

describe('the day a repeat is made on next', () => {
  const MONDAY = '2027-01-04';
  const mondays = rhythm({ unit: 'week', every: 1, weekdays: [1] }, '2026-12-07');
  const after = (over: Partial<Parameters<typeof nextDayOf>[0]>): string | null =>
    nextDayOf({ rhythm: mondays, dueOn: null, madeOn: null, today: MONDAY, ...over });

  test('the day it has stands, a missed one too, until its last day is before it', () => {
    expect(after({ dueOn: '2027-01-11' })).toBe('2027-01-11');
    expect(after({ dueOn: '2026-12-28', madeOn: '2026-12-21' })).toBe('2026-12-28');
    const ends = (endsOn: string): string | null =>
      after({ dueOn: '2027-01-11', rhythm: { ...mondays, endsOn } });
    expect(ends('2027-01-11')).toBe('2027-01-11');
    expect(ends('2027-01-10')).toBeNull();
  });

  test('without one it is the first from today on, today among them only while it is not made', () => {
    expect(after({})).toBe(MONDAY);
    expect(after({ madeOn: '2026-12-28' })).toBe(MONDAY);
    expect(after({ madeOn: MONDAY })).toBe('2027-01-11');
    // Made for a day that is still to come where the workspace is now: its zone moved west since.
    expect(after({ madeOn: '2027-01-11' })).toBe('2027-01-18');
    expect(after({ madeOn: MONDAY, rhythm: { ...mondays, endsOn: '2027-01-10' } })).toBeNull();
  });
});

describe('the days to come, as the worker will make them', () => {
  const FRIDAY = '2027-01-08';
  const daily = rhythm({ unit: 'day', every: 1 }, '2027-01-01');
  const mondays = rhythm({ unit: 'week', every: 1, weekdays: [1] }, '2026-12-07');
  const said = (over: Partial<Parameters<typeof daysToCome>[0]>): readonly string[] =>
    daysToCome({ rhythm: daily, dueOn: null, madeOn: null, today: FRIDAY, ...over }, 3);

  test('of the days that were missed the newest alone, and those after today', () => {
    expect(said({ dueOn: '2027-01-05', madeOn: '2027-01-04' })).toEqual([
      FRIDAY,
      '2027-01-09',
      '2027-01-10',
    ]);
    // Two Mondays were missed: the one of this week is made today, for its own day.
    expect(said({ rhythm: mondays, dueOn: '2026-12-28', madeOn: '2026-12-21' })).toEqual([
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
    ]);
  });

  test('those that are still to come one by one, up to the last day', () => {
    expect(said({ dueOn: '2027-01-09' })).toEqual(['2027-01-09', '2027-01-10', '2027-01-11']);
    expect(said({ dueOn: FRIDAY, rhythm: { ...daily, endsOn: '2027-01-09' } })).toEqual([
      FRIDAY,
      '2027-01-09',
    ]);
    // Its last day was missed: made late, and nothing after it.
    expect(said({ dueOn: '2027-01-05', rhythm: { ...daily, endsOn: '2027-01-06' } })).toEqual([
      '2027-01-06',
    ]);
    expect(said({ rhythm: { ...daily, endsOn: '2027-01-06' } })).toEqual([]);
  });
});
