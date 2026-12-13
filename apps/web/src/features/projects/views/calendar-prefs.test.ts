import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import {
  DEFAULT_CALENDAR_PREFS,
  calendarPrefsKey,
  readCalendarPrefs,
  useCalendarPrefs,
  writeCalendarPrefs,
} from './calendar-prefs';
import { installDom } from '../../../testing/dom';

installDom();
afterEach(() => {
  localStorage.clear();
});

describe('what a person chose on a Calendar', () => {
  test('keeps month or week, spans and the tray per person, project and view', () => {
    const key = calendarPrefsKey('u1', 'p1', 'calendar');
    expect(key).toBe('purlay.projects.calendar.v1.u1.p1.calendar');
    writeCalendarPrefs(key, { mode: 'week', spans: false, tray: true });
    expect(readCalendarPrefs(localStorage.getItem(key))).toEqual({
      mode: 'week',
      spans: false,
      tray: true,
    });
    expect(readCalendarPrefs(localStorage.getItem(calendarPrefsKey('u1', 'p1', 'other')))).toEqual(
      DEFAULT_CALENDAR_PREFS,
    );
  });

  test('opens a month with spans on and the tray left to the width', () => {
    expect(DEFAULT_CALENDAR_PREFS).toEqual({ mode: 'month', spans: true, tray: null });
  });

  test('reads what it can from a damaged or newer value and defaults the rest', () => {
    expect(readCalendarPrefs('{nope')).toEqual(DEFAULT_CALENDAR_PREFS);
    expect(readCalendarPrefs('"text"')).toEqual(DEFAULT_CALENDAR_PREFS);
    expect(readCalendarPrefs(JSON.stringify({ v: 2, mode: 'week' }))).toEqual(
      DEFAULT_CALENDAR_PREFS,
    );
    expect(readCalendarPrefs(JSON.stringify({ v: 1, mode: 'year', spans: 'yes' }))).toEqual(
      DEFAULT_CALENDAR_PREFS,
    );
  });

  test('a store that refuses a write loses nothing but the memory', () => {
    const kept = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): Storage => {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(() => {
        writeCalendarPrefs('k', DEFAULT_CALENDAR_PREFS);
      }).not.toThrow();
      // And one that cannot be read gives the default, a choice made there living for the page.
      const hook = renderHook(() => useCalendarPrefs('k'));
      expect(hook.result.current[0]).toEqual(DEFAULT_CALENDAR_PREFS);
      act(() => {
        hook.result.current[1]({ mode: 'week' });
      });
      expect(hook.result.current[0].mode).toBe('week');
      hook.unmount();
    } finally {
      if (kept !== undefined) Object.defineProperty(window, 'localStorage', kept);
    }
  });

  test('the hook reads a view’s own, writes a change, and reads another view’s when the key changes', () => {
    const first = calendarPrefsKey('me', 'p1', 'calendar');
    const second = calendarPrefsKey('me', 'p1', 'v-2');
    writeCalendarPrefs(second, { mode: 'week', spans: false, tray: true });
    const hook = renderHook(({ key }) => useCalendarPrefs(key), { initialProps: { key: first } });
    expect(hook.result.current[0]).toEqual(DEFAULT_CALENDAR_PREFS);
    act(() => {
      hook.result.current[1]({ spans: false });
    });
    expect(readCalendarPrefs(localStorage.getItem(first))).toEqual({
      mode: 'month',
      spans: false,
      tray: null,
    });
    hook.rerender({ key: second });
    expect(hook.result.current[0]).toEqual({ mode: 'week', spans: false, tray: true });
    hook.unmount();
  });
});
