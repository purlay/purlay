import { describe, expect, test } from 'bun:test';
import { createFormatters } from '../../i18n/format';
import type { Clock } from '../../lib/clock';
import { localToday } from './today';

const at = (instant: string): Clock => ({ now: () => new Date(instant) });

describe('the viewer’s own day', () => {
  test('is the day where they are, not the server’s UTC day, around midnight far from UTC', () => {
    const istanbul = createFormatters('tr', 'Europe/Istanbul');
    // 21:30 UTC on the 29th is 00:30 on the 30th in Istanbul.
    expect(localToday(istanbul, at('2026-11-29T21:30:00.000Z')).day).toBe('2026-11-30');
    // 20:30 UTC is 23:30 on the 29th there.
    expect(localToday(istanbul, at('2026-11-29T20:30:00.000Z')).day).toBe('2026-11-29');
    const honolulu = createFormatters('en', 'Pacific/Honolulu');
    expect(localToday(honolulu, at('2026-11-30T09:30:00.000Z')).day).toBe('2026-11-29');
    const auckland = createFormatters('en', 'Pacific/Auckland');
    expect(localToday(auckland, at('2026-11-29T11:30:00.000Z')).day).toBe('2026-11-30');
  });

  test('says how long until it turns: to the viewer’s next midnight', () => {
    const istanbul = createFormatters('tr', 'Europe/Istanbul');
    // 23:30 in Istanbul: half an hour to go.
    expect(localToday(istanbul, at('2026-11-29T20:30:00.000Z')).turnsInMs).toBe(30 * 60_000);
    // The last day of a year turns into the first of the next.
    const utc = createFormatters('en', 'UTC');
    expect(localToday(utc, at('2026-12-31T23:59:00.000Z'))).toEqual({
      day: '2026-12-31',
      turnsInMs: 60_000,
    });
  });
});
