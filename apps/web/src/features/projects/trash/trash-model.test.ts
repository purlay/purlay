/** What the Trash page works out (`trash-model.ts`): the days left by the workspace's calendar, and who takes a gone row's focus. */
import { describe, expect, test } from 'bun:test';
import { dayInZone } from '@purlay/types';
import { besideGone, daysLeft } from './trash-model';

const dayOf = (at: string): string => dayInZone('Europe/Istanbul', at);
const NOW = new Date('2026-12-28T09:00:00.000Z');

describe('the days a deletion has left', () => {
  test('are counted by the calendar of the workspace, not by the hours between', () => {
    expect(daysLeft({ purgeAt: '2027-01-27T09:00:00.000Z' }, NOW, dayOf)).toBe(30);
    // 21:30 UTC is the next day in Istanbul.
    expect(daysLeft({ purgeAt: '2026-12-28T21:30:00.000Z' }, NOW, dayOf)).toBe(1);
  });

  test('are none on its last day, and never fewer once it is past', () => {
    expect(daysLeft({ purgeAt: '2026-12-28T20:59:00.000Z' }, NOW, dayOf)).toBe(0);
    expect(daysLeft({ purgeAt: '2026-12-26T09:00:00.000Z' }, NOW, dayOf)).toBe(0);
  });
});

describe('who takes the focus of a row that has left', () => {
  test('the rows after it, then those before it, the nearest first, of those still there', () => {
    expect(besideGone(['a', 'b', 'c', 'd'], ['a', 'b', 'd'], 'c')).toEqual(['d', 'b', 'a']);
    expect(besideGone(['a', 'b', 'c'], ['a'], 'c')).toEqual(['a']);
    expect(besideGone(['a'], [], 'a')).toEqual([]);
    expect(besideGone(['a'], ['a'], 'x')).toEqual([]);
  });
});
