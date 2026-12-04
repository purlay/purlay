/**
 * The preview's workspaces read their days as their team does (D-375): made with Istanbul's zone, and their plans dated from
 * Istanbul's day, so a project due today is due today on screen at any hour of the seed. One is left with no zone, for the notice.
 */
import { describe, expect, test } from 'bun:test';
import { canonicalTimeZone } from '@purlay/types';
import { PREVIEW_TIME_ZONE, WORKSPACE_PLANS, previewDayOf } from './workspaces';
import { VIEWER } from './people';

describe('the preview’s workspaces', () => {
  test('are made in a zone the server keeps, all but one the viewer owns', () => {
    expect(canonicalTimeZone(PREVIEW_TIME_ZONE)).toBe(PREVIEW_TIME_ZONE);
    expect(WORKSPACE_PLANS.onizleme.timeZone).toBe(PREVIEW_TIME_ZONE);
    const unzoned = Object.values(WORKSPACE_PLANS).filter((plan) => !('timeZone' in plan));
    expect(unzoned.map((plan) => [plan.slug, plan.owner])).toEqual([['dolu', VIEWER]]);
  });

  test('date their plans from Istanbul’s day, not UTC’s', () => {
    // 22:30 UTC on 3 December is 01:30 on 4 December in Istanbul (UTC+3, no daylight saving).
    expect(previewDayOf(new Date('2026-12-03T22:30:00.000Z'))).toBe('2026-12-04');
    expect(previewDayOf(new Date('2026-12-03T20:59:59.000Z'))).toBe('2026-12-03');
  });
});
