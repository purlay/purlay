import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import {
  useTimelinePrefs,
  DEFAULT_TIMELINE_PREFS,
  readTimelinePrefs,
  timelinePrefsKey,
  writeTimelinePrefs,
} from './timeline-prefs';

installDom();

afterEach(() => {
  localStorage.clear();
});

describe('a Timeline view’s zoom and tray, kept per person on this device', () => {
  test('each view of each project of each person has its own', () => {
    expect(timelinePrefsKey('me', 'p1', 'timeline')).not.toBe(timelinePrefsKey('me', 'p1', 'v-2'));
    expect(timelinePrefsKey('me', 'p1', 'timeline')).not.toBe(
      timelinePrefsKey('you', 'p1', 'timeline'),
    );
  });

  test('nothing kept, a value of another version, or one that cannot be read is the default: by week, tray as the width says', () => {
    expect(readTimelinePrefs(null)).toEqual(DEFAULT_TIMELINE_PREFS);
    expect(readTimelinePrefs('{')).toEqual(DEFAULT_TIMELINE_PREFS);
    expect(readTimelinePrefs(JSON.stringify({ v: 9, zoom: 'day', tray: true }))).toEqual(
      DEFAULT_TIMELINE_PREFS,
    );
    expect(DEFAULT_TIMELINE_PREFS).toEqual({ zoom: 'week', tray: null });
  });

  test('what is kept is read back; what this build does not know is left at its default', () => {
    const key = timelinePrefsKey('me', 'p1', 'timeline');
    writeTimelinePrefs(key, { zoom: 'quarter', tray: false });
    expect(readTimelinePrefs(localStorage.getItem(key))).toEqual({ zoom: 'quarter', tray: false });
    expect(readTimelinePrefs(JSON.stringify({ v: 1, zoom: 'decade', tray: 'yes' }))).toEqual(
      DEFAULT_TIMELINE_PREFS,
    );
  });

  test('a store that refuses the write keeps the page working', () => {
    const kept = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): Storage => {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(() => {
        writeTimelinePrefs('k', { zoom: 'day', tray: true });
      }).not.toThrow();
    } finally {
      if (kept !== undefined) Object.defineProperty(window, 'localStorage', kept);
    }
  });

  test('the hook reads a view’s own, writes a change, and reads another view’s when the key changes', () => {
    const first = timelinePrefsKey('me', 'p1', 'timeline');
    const second = timelinePrefsKey('me', 'p1', 'v-2');
    writeTimelinePrefs(second, { zoom: 'day', tray: true });
    const hook = renderHook(({ key }) => useTimelinePrefs(key), { initialProps: { key: first } });
    expect(hook.result.current[0]).toEqual(DEFAULT_TIMELINE_PREFS);
    act(() => {
      hook.result.current[1]({ zoom: 'month' });
    });
    expect(hook.result.current[0]).toEqual({ zoom: 'month', tray: null });
    expect(readTimelinePrefs(localStorage.getItem(first))).toEqual({ zoom: 'month', tray: null });
    hook.rerender({ key: second });
    expect(hook.result.current[0]).toEqual({ zoom: 'day', tray: true });
    hook.unmount();
  });

  test('a store that cannot be read gives the default', () => {
    const kept = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): Storage => {
        throw new Error('SecurityError');
      },
    });
    try {
      const hook = renderHook(() => useTimelinePrefs('k'));
      expect(hook.result.current[0]).toEqual(DEFAULT_TIMELINE_PREFS);
      hook.unmount();
    } finally {
      if (kept !== undefined) Object.defineProperty(window, 'localStorage', kept);
    }
  });
});
