/** What the form of an item that repeats holds, is told wrong and shows before it is saved (D-521): the days the server will give. */
import { describe, expect, test } from 'bun:test';
import { settledRule, type ItemRepeatRule } from '@purlay/types';
import {
  changeOf,
  comingDays,
  fieldsOf,
  firstFields,
  formProblems,
  ruleOf,
  type RepeatFields,
} from './repeat-form';

const weekly = (weekdays: number[], every = 1): ItemRepeatRule => ({
  unit: 'week',
  every,
  weekdays,
});
const monthly = (day: number, every = 1): ItemRepeatRule => ({ unit: 'month', every, day });

describe('the form’s fields', () => {
  test('begin with every week on the weekday it is', () => {
    // A Wednesday.
    const fields = firstFields('2026-12-30');
    expect(ruleOf(fields.rhythm)).toEqual(weekly([3]));
    expect(fields.endsOn).toBeNull();
    expect(fields.rhythm.day).toBe('30');
  });

  test('come from a rule and go back to it', () => {
    for (const rule of [{ unit: 'day', every: 10 } as const, weekly([5, 1], 2), monthly(31, 12)]) {
      const { rhythm } = fieldsOf({ rule, startsOn: '2026-12-01', endsOn: null });
      expect(ruleOf(rhythm)).toEqual(settledRule(rule));
    }
  });

  test('a number that is none, is too low or too high is no rule', () => {
    const { rhythm } = firstFields('2026-12-30');
    for (const every of ['', '0', '-1', '1.5', '1e1', 'iki', '53'])
      expect(ruleOf({ ...rhythm, every })).toBeNull();
    expect(ruleOf({ ...rhythm, every: ' 52 ' })).toEqual(weekly([3], 52));
    expect(ruleOf({ ...rhythm, unit: 'month', day: '32' })).toBeNull();
    expect(ruleOf({ ...rhythm, unit: 'month', every: '61' })).toBeNull();
    expect(ruleOf({ ...rhythm, unit: 'day', every: '365' })).toEqual({ unit: 'day', every: 365 });
  });

  test('says which field is wrong', () => {
    const fields = firstFields('2026-12-30');
    const wrong = (rhythm: Partial<RepeatFields['rhythm']>): readonly string[] =>
      formProblems({ ...fields, rhythm: { ...fields.rhythm, ...rhythm } });
    expect(wrong({})).toEqual([]);
    expect(wrong({ every: '0', weekdays: [] })).toEqual(['every', 'weekdays']);
    expect(wrong({ unit: 'month', day: '' })).toEqual(['day']);
    // What another unit would need is not asked for.
    expect(wrong({ unit: 'day', weekdays: [], day: '' })).toEqual([]);
  });
});

describe('the days that come before anything is saved', () => {
  const TODAY = '2026-12-30';
  const created = (
    rule: ItemRepeatRule,
    endsOn: string | null = null,
    today = TODAY,
  ): readonly string[] => comingDays({ rule, endsOn }, null, today);

  test('of a new one, from tomorrow on: today’s is the item itself', () => {
    expect(created(weekly([3]))).toEqual(['2027-01-06', '2027-01-13', '2027-01-20']);
    expect(created({ unit: 'day', every: 1 })).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });

  test('the 31st is a short month’s last day, and the 31st again after it', () => {
    expect(created(monthly(31), null, '2027-01-31')).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(created(monthly(29, 12), null, '2028-02-29')).toEqual([
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
    ]);
  });

  test('none past the last day, and none at all when it ends before it comes', () => {
    expect(created(weekly([3]), '2027-01-13')).toEqual(['2027-01-06', '2027-01-13']);
    expect(created(weekly([3]), '2027-01-05')).toEqual([]);
  });

  const saved = {
    rule: weekly([1]),
    startsOn: '2026-12-07',
    endsOn: null,
    nextOn: '2027-01-04',
    madeOn: '2026-12-28',
  };

  test('of one as it is saved, the day it has; of those missed the newest alone', () => {
    expect(comingDays(saved, saved, TODAY)).toEqual(['2027-01-04', '2027-01-11', '2027-01-18']);
    const missed = { ...saved, nextOn: '2026-12-14', madeOn: '2026-12-07' };
    expect(comingDays(missed, missed, TODAY)).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
    const daily = { ...missed, rule: { unit: 'day', every: 1 } as const, nextOn: '2026-12-27' };
    expect(comingDays(daily, daily, TODAY)).toEqual([TODAY, '2026-12-31', '2027-01-01']);
  });

  test('another rhythm is counted from today, today among them unless it was made', () => {
    expect(comingDays({ rule: weekly([3]), endsOn: null }, saved, TODAY)[0]).toBe(TODAY);
    expect(
      comingDays({ rule: weekly([3]), endsOn: null }, { ...saved, madeOn: TODAY }, TODAY)[0],
    ).toBe('2027-01-06');
    // Every 2 weeks: this week is the first.
    expect(comingDays({ rule: weekly([1], 2), endsOn: null }, saved, TODAY)[0]).toBe('2027-01-11');
  });

  test('another last day keeps the next one, and one that had ended goes on from today', () => {
    expect(comingDays({ rule: saved.rule, endsOn: '2027-01-11' }, saved, TODAY)).toEqual([
      '2027-01-04',
      '2027-01-11',
    ]);
    const ended = { ...saved, endsOn: '2026-12-21', nextOn: null };
    expect(comingDays({ rule: saved.rule, endsOn: null }, ended, TODAY)[0]).toBe('2027-01-04');
    expect(comingDays(ended, ended, TODAY)).toEqual([]);
  });

  test('of a paused one, those it would go on with', () => {
    const paused = { ...saved, nextOn: null };
    expect(comingDays(paused, paused, TODAY)[0]).toBe('2027-01-04');
    // Today's is among them while it is not made, and not once it is.
    const monday = '2027-01-04';
    expect(comingDays(paused, paused, monday)[0]).toBe(monday);
    const made = { ...paused, madeOn: monday };
    expect(comingDays(made, made, monday)[0]).toBe('2027-01-11');
  });
});

describe('what a save sends', () => {
  const saved = { rule: weekly([1, 5]), startsOn: '2026-12-07', endsOn: null };
  const fields = fieldsOf(saved);

  test('nothing for the same, and only what is another', () => {
    expect(changeOf(fields, saved)).toEqual({});
    expect(changeOf({ ...fields, endsOn: '2027-06-30' }, saved)).toEqual({ endsOn: '2027-06-30' });
    expect(changeOf({ ...fields, rhythm: { ...fields.rhythm, every: '2' } }, saved)).toEqual({
      rule: weekly([1, 5], 2),
    });
    // The same rhythm, its days pressed in another order and a day of the month left from a look at Month.
    expect(
      changeOf({ ...fields, rhythm: { ...fields.rhythm, weekdays: [5, 1], day: '9' } }, saved),
    ).toEqual({});
  });
});
