import { describe, expect, test } from 'bun:test';
import { SCHEDULE_AHEAD_MAX_DAYS, SCHEDULE_AHEAD_MIN_MS } from '@purlay/types';
import { DAY_MS } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { requireWithinScheduleWindow } from './schedule-window';

const now = new Date('2026-11-18T10:00:00Z');
const after = (ms: number): Date => new Date(now.getTime() + ms);

describe('the window a scheduled time must fall in', () => {
  test.each([
    ['the shared minimum', SCHEDULE_AHEAD_MIN_MS],
    ['the shared maximum', SCHEDULE_AHEAD_MAX_DAYS * DAY_MS],
  ])('%s is accepted', (_name, ahead) => {
    expect(() => {
      requireWithinScheduleWindow(after(ahead), now, 'sendAt');
    }).not.toThrow();
  });

  test.each([
    ['a millisecond under the shared minimum', SCHEDULE_AHEAD_MIN_MS - 1],
    ['a millisecond over the shared maximum', SCHEDULE_AHEAD_MAX_DAYS * DAY_MS + 1],
    ['the past', -1],
    ['an invalid date', Number.NaN],
  ])('%s is refused under the field asked about', (_name, ahead) => {
    const refusal = ((): unknown => {
      try {
        requireWithinScheduleWindow(after(ahead), now, 'remindAt');
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect(refusal).toBeInstanceOf(AppError);
    const { body } = refusal as AppError;
    if (body.code !== 'VALIDATION_FAILED') throw new Error(`refused as ${body.code}`);
    expect(Object.keys(body.details.fields)).toEqual(['remindAt']);
  });
});
