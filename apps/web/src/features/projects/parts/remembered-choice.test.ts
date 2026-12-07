/**
 * The option a split button runs by default is the person's last choice in that place: kept in this browser, and kept for the
 * page when the browser refuses to store it (a private window), so the choice still works until the page goes.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { rememberedKey, useRememberedChoice } from './remembered-choice';

installDom();

const OFFERED = ['task', 'bug', 'epic'] as const;

/** The working storage, held while a test swaps in a refusing one. */
let working: Storage | undefined;

const restoreStorage = (): void => {
  if (working === undefined) return;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: working });
  working = undefined;
};

/** A storage that refuses every read and write, as a private window's does. */
const refuseStorage = (): void => {
  working = localStorage;
  const refused = (): never => {
    throw new Error('refused');
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: refused, setItem: refused },
  });
};

afterEach(() => {
  restoreStorage();
  localStorage.clear();
});

describe('a remembered choice in a browser that refuses storage', () => {
  test('is kept for the page: the hook answers with it and a second reader of the same place sees it too', () => {
    refuseStorage();
    const first = renderHook(() => useRememberedChoice('refused-person', 'project:p1', OFFERED));
    const second = renderHook(() => useRememberedChoice('refused-person', 'project:p1', OFFERED));
    expect(first.result.current[0]).toBe('task');

    act(() => {
      first.result.current[1]('bug');
    });

    expect(first.result.current[0]).toBe('bug');
    expect(second.result.current[0]).toBe('bug');
  });

  test('gives way to the stored value once storage works again', () => {
    refuseStorage();
    const view = renderHook(() => useRememberedChoice('recovering-person', 'project:p1', OFFERED));
    act(() => {
      view.result.current[1]('bug');
    });
    expect(view.result.current[0]).toBe('bug');

    restoreStorage();
    act(() => {
      view.result.current[1]('epic');
    });

    expect(view.result.current[0]).toBe('epic');
    expect(localStorage.getItem(rememberedKey('recovering-person', 'project:p1'))).toBe('epic');
  });
});
