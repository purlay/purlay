/** What the Timeline says (`timeline-words.ts`): its scale's labels and each row's name, in English and Turkish. */
import { describe, expect, test } from 'bun:test';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { dayNumber } from './timeline-model';
import {
  itemRowLabel,
  resizeWords,
  stageRowLabel,
  tickLabel,
  timelineWords,
  whenWords,
} from './timeline-words';

const EN = timelineWords('en', createTranslate('en', en));
const TR = timelineWords('tr', createTranslate('tr', tr));
const at = dayNumber;

describe('the scale’s labels', () => {
  test('a month over days or weeks is its name and year; a year is its number', () => {
    expect(tickLabel(EN, 'top', 'week', at('2026-12-01'), 31, 16)).toBe('December 2026');
    expect(tickLabel(TR, 'top', 'day', at('2026-12-01'), 31, 48)).toBe('Aralık 2026');
    expect(tickLabel(EN, 'top', 'month', at('2026-01-01'), 365, 4)).toBe('2026');
  });

  test('a day is its weekday and number when there is room, its number when not', () => {
    expect(tickLabel(EN, 'bottom', 'day', at('2026-12-14'), 1, 48)).toBe('Mo 14');
    expect(tickLabel(EN, 'bottom', 'day', at('2026-12-14'), 1, 30)).toBe('14');
    expect(tickLabel(TR, 'bottom', 'day', at('2026-12-14'), 1, 48)).toBe('Pt 14');
  });

  test('a week is the day it starts, with its month when there is room', () => {
    expect(tickLabel(EN, 'bottom', 'week', at('2026-12-14'), 7, 16)).toBe('Dec 14');
    expect(tickLabel(EN, 'bottom', 'week', at('2026-12-14'), 7, 10)).toBe('14');
  });

  test('a month is its name, short when narrow; a quarter its number', () => {
    expect(tickLabel(EN, 'bottom', 'month', at('2026-12-01'), 31, 4)).toBe('December');
    expect(tickLabel(EN, 'bottom', 'month', at('2026-12-01'), 31, 1.5)).toBe('Dec');
    expect(tickLabel(EN, 'bottom', 'quarter', at('2026-10-01'), 92, 2)).toBe('Q4');
    expect(tickLabel(TR, 'bottom', 'quarter', at('2026-10-01'), 92, 2)).toBe('Ç4');
  });
});

describe('when an item is', () => {
  test('each kind of span in words', () => {
    expect(whenWords(EN, { kind: 'bar', start: at('2026-12-01'), end: at('2026-12-04') })).toBe(
      'Dec 1 – Dec 4, 4 days',
    );
    expect(whenWords(EN, { kind: 'bar', start: at('2026-12-01'), end: at('2026-12-01') })).toBe(
      'Dec 1, 1 day',
    );
    expect(
      whenWords(EN, { kind: 'milestone', start: at('2026-12-04'), end: at('2026-12-04') }),
    ).toBe('due Dec 4');
    expect(whenWords(EN, { kind: 'assumed', start: at('2026-12-02'), end: at('2026-12-04') })).toBe(
      'due Dec 4, start assumed Dec 2 from its estimate',
    );
    expect(whenWords(EN, { kind: 'open', start: at('2026-12-02'), end: at('2026-12-04') })).toBe(
      'starts Dec 2, no due date',
    );
    expect(whenWords(EN, null)).toBe('no dates');
    expect(whenWords(TR, null)).toBe('tarih yok');
  });
});

describe('the chip over a held edge', () => {
  test('says the days the bar would cover and how many, in each language', () => {
    expect(resizeWords(EN, at('2026-12-07'), at('2026-12-14'))).toBe('Dec 7 – Dec 14 · 8 days');
    expect(resizeWords(EN, at('2026-12-14'), at('2026-12-14'))).toBe('Dec 14 · 1 day');
    expect(resizeWords(TR, at('2026-12-30'), at('2027-01-02'))).toMatch(/ · 4 gün$/);
  });
});

describe('a row’s name, for a screen reader', () => {
  test('an item: its key, title, status, dates, lateness and assignee', () => {
    expect(
      itemRowLabel(EN, {
        key: 'WEB-4',
        title: 'Wireframes',
        status: 'In progress',
        span: { kind: 'bar', start: at('2026-12-01'), end: at('2026-12-04') },
        late: 2,
        assignee: 'Ayşe Kaya',
      }),
    ).toBe('WEB-4 Wireframes, In progress, Dec 1 – Dec 4, 4 days, 2 days late, Ayşe Kaya');
    expect(
      itemRowLabel(TR, {
        key: 'WEB-5',
        title: 'Yerelleştirme',
        status: 'Yapılacak',
        span: null,
        late: 0,
        assignee: null,
      }),
    ).toBe('WEB-5 Yerelleştirme, Yapılacak, tarih yok');
  });

  test('an item with links says what blocks it, what it starts before, and the critical path and slack it is on', () => {
    const base = {
      key: 'WEB-4',
      title: 'Wireframes',
      status: 'In progress',
      span: { kind: 'bar', start: at('2026-12-01'), end: at('2026-12-04') },
      late: 0,
      assignee: null,
    } as const;
    expect(
      itemRowLabel(EN, {
        ...base,
        marks: {
          blockedBy: ['WEB-1', 'WEB-2 (other project)'],
          conflictsWith: ['WEB-1'],
          critical: true,
          slackDays: 0,
        },
      }),
    ).toBe(
      'WEB-4 Wireframes, In progress, Dec 1 – Dec 4, 4 days, blocked by WEB-1, WEB-2 (other project), starts before WEB-1 ends, on the critical path',
    );
    expect(
      itemRowLabel(TR, {
        ...base,
        marks: { blockedBy: ['WEB-1'], conflictsWith: [], critical: false, slackDays: 3 },
      }),
    ).toBe(
      'WEB-4 Wireframes, In progress, 1 Ara – 4 Ara, 4 gün, engelleyen: WEB-1, 3 iş günü boşluk',
    );
  });

  test('a stage: its title, how much is done and the days its work spans', () => {
    expect(
      stageRowLabel(EN, {
        title: 'Discovery',
        done: 3,
        total: 5,
        start: at('2026-11-02'),
        end: at('2026-11-20'),
      }),
    ).toBe('Discovery, 3 of 5 done, Nov 2 – Nov 20');
    expect(stageRowLabel(EN, { title: 'Launch', done: 0, total: 0, start: null, end: null })).toBe(
      'Launch, 0 of 0 done',
    );
  });

  test('given today, a day of another year carries its year', () => {
    const words = timelineWords('en', createTranslate('en', en), at('2026-12-12'));
    expect(words.day(at('2026-12-20'))).toBe('Dec 20');
    expect(words.day(at('2027-01-05'))).toBe('Jan 5, 2027');
  });
});
