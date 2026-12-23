/** The deadline of a known flaky test (D-46): its working day, and what is said when it is over. */
import { describe, expect, test } from 'bun:test';
import type { BoardIssue } from './board-rules';
import {
  dayOver,
  deadlineRepairs,
  DEADLINE_MARK,
  holdingTheRelease,
  isFlakyTest,
  isPastItsDay,
} from './flaky';
import { boardIssue } from './testing/board-issue';

const flaky = (over: Partial<BoardIssue> = {}): BoardIssue =>
  boardIssue({
    number: 5,
    type: 'Bug',
    parent: 2313,
    createdAt: '2026-12-21T09:30:00Z',
    ...over,
  });

describe('a flaky test', () => {
  test('is an open bug under the epic of flaky tests', () => {
    expect(isFlakyTest(flaky())).toBe(true);
    expect(isFlakyTest(flaky({ type: 'Task' }))).toBe(false);
    expect(isFlakyTest(flaky({ parent: 7 }))).toBe(false);
    expect(isFlakyTest(flaky({ parent: null }))).toBe(false);
    expect(isFlakyTest(flaky({ state: 'CLOSED' }))).toBe(false);
  });
});

describe('its working day', () => {
  test.each([
    ['a Monday', '2026-12-21T09:30:00Z', '2026-12-22T09:30:00.000Z'],
    ['a Friday, over the weekend', '2026-12-18T15:00:00Z', '2026-12-21T15:00:00.000Z'],
    ['a Friday at midnight, all of it', '2026-12-18T00:00:00Z', '2026-12-19T00:00:00.000Z'],
    ['a Saturday, as if on Monday', '2026-12-19T11:20:22Z', '2026-12-22T00:00:00.000Z'],
    ['a Sunday, the same', '2026-12-20T23:08:17Z', '2026-12-22T00:00:00.000Z'],
    ['the last day of a year', '2026-12-31T23:00:00Z', '2027-01-01T23:00:00.000Z'],
  ])('opened on %s', (_, opened, over) => {
    expect(dayOver(opened).toISOString()).toBe(over);
  });

  test('a time that cannot be read is an error, not a day that never ends', () => {
    expect(() => dayOver('')).toThrow('no time an issue was opened');
  });

  test('is past only when it is over and nobody looks after the test', () => {
    const after = new Date('2026-12-22T09:30:00.001Z');
    expect(isPastItsDay(flaky(), new Date('2026-12-22T09:30:00Z'))).toBe(false);
    expect(isPastItsDay(flaky(), after)).toBe(true);
    expect(isPastItsDay(flaky({ assignees: ['a'] }), after)).toBe(false);
    expect(isPastItsDay(flaky({ closingPullRequests: [9] }), after)).toBe(false);
    expect(isPastItsDay(flaky({ parent: null }), after)).toBe(false);
  });
});

test('a release is held by those older than seven days, weekends counted, whoever holds them', () => {
  const now = new Date('2026-12-28T09:30:00Z');
  const issues = [
    flaky({ number: 9, createdAt: '2026-11-07T00:00:00Z', assignees: ['a'] }),
    flaky({ number: 4, createdAt: '2026-12-21T09:29:59Z', closingPullRequests: [8] }),
    flaky({ number: 3 }),
    flaky({ number: 2, createdAt: '2026-11-07T00:00:00Z', parent: null }),
  ];
  expect(holdingTheRelease(issues, now).map(({ number }) => number)).toEqual([4, 9]);
});

describe('what is said on the issue', () => {
  const said = (before: readonly string[]): (readonly [number, string])[] => {
    const added: (readonly [number, string])[] = [];
    const repairs = deadlineRepairs([flaky()], {
      comments: () => before.map((body, at) => ({ id: String(at), body })),
      add: (issue, body) => added.push([issue, body]),
    });
    expect(added).toEqual([]);
    expect(repairs.map(({ run }) => run())).toEqual(repairs.map(() => true));
    return added;
  };

  test('is when its day was over, how to take it, and what it holds up', () => {
    const [note] = said(['another comment']);
    expect(note?.[0]).toBe(5);
    expect(note?.[1]).toStartWith(`${DEADLINE_MARK}\n`);
    expect(note?.[1]).toContain('(2026-12-22 09:30 UTC)');
    expect(note?.[1]).toContain('bun run claim 5');
    expect(note?.[1]).toContain('older than 7 days');
  });

  test('is said once, and a quote of it is not it', () => {
    expect(said([`${DEADLINE_MARK}\nsaid before, in other words`])).toEqual([]);
    expect(said([`> ${DEADLINE_MARK}`])).toHaveLength(1);
  });
});
