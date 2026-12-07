/**
 * Which Board columns a person folded (addendum Q5): kept per user and project on this device; a store that is broken, refused
 * or holds something else leaves every column open, and a fold made then lives for the page only.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { useCollapsedColumns } from './collapsed-columns';

installDom();

const KEY = 'purlay.projects.collapsedColumns.u1.p1';

afterEach(() => {
  localStorage.clear();
});

/** The page's storage with one method failing as a private window's does, until the returned function puts it back. */
const breaking = (method: 'getItem' | 'setItem'): (() => void) => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const kept = localStorage;
  const refusing = {
    getItem: (key: string): string | null => {
      if (method === 'getItem') throw new DOMException('insecure', 'SecurityError');
      return kept.getItem(key);
    },
    setItem: (key: string, value: string): void => {
      if (method === 'setItem') throw new DOMException('quota', 'QuotaExceededError');
      kept.setItem(key, value);
    },
    removeItem: (key: string): void => {
      kept.removeItem(key);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: refusing, configurable: true });
  return (): void => {
    if (real !== undefined) Object.defineProperty(globalThis, 'localStorage', real);
  };
};

describe('the folded Board columns', () => {
  test('a fold is kept for this person and project, and opened again it leaves nothing behind', () => {
    const first = renderHook(() => useCollapsedColumns('u1', 'p1'));
    expect([...first.result.current.collapsed]).toEqual([]);
    act(() => {
      first.result.current.setCollapsed('doing', true);
    });
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(['doing']);
    first.unmount();

    // Another visit starts as it was left; another project or person does not share it.
    const again = renderHook(() => useCollapsedColumns('u1', 'p1'));
    expect([...again.result.current.collapsed]).toEqual(['doing']);
    expect([...renderHook(() => useCollapsedColumns('u1', 'p2')).result.current.collapsed]).toEqual(
      [],
    );
    expect([...renderHook(() => useCollapsedColumns('u2', 'p1')).result.current.collapsed]).toEqual(
      [],
    );
    act(() => {
      again.result.current.setCollapsed('doing', false);
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test('folding a column that is folded, or opening one that is open, changes nothing', () => {
    const hook = renderHook(() => useCollapsedColumns('u1', 'p1'));
    const before = hook.result.current.collapsed;
    act(() => {
      hook.result.current.setCollapsed('doing', false);
    });
    expect(hook.result.current.collapsed).toBe(before);
    act(() => {
      hook.result.current.setCollapsed('doing', true);
    });
    const folded = hook.result.current.collapsed;
    act(() => {
      hook.result.current.setCollapsed('doing', true);
    });
    expect(hook.result.current.collapsed).toBe(folded);
  });

  test('what the store holds that is not a list of names leaves every column open', () => {
    localStorage.setItem(KEY, '{"doing":true}');
    expect([...renderHook(() => useCollapsedColumns('u1', 'p1')).result.current.collapsed]).toEqual(
      [],
    );
    localStorage.setItem(KEY, '["doing", 7, null, "done"]');
    expect([...renderHook(() => useCollapsedColumns('u1', 'p1')).result.current.collapsed]).toEqual(
      ['doing', 'done'],
    );
    localStorage.setItem(KEY, 'not json');
    expect([...renderHook(() => useCollapsedColumns('u1', 'p1')).result.current.collapsed]).toEqual(
      [],
    );
  });

  test('a store that cannot be read leaves every column open', () => {
    localStorage.setItem(KEY, '["doing"]');
    const mend = breaking('getItem');
    try {
      expect([
        ...renderHook(() => useCollapsedColumns('u1', 'p1')).result.current.collapsed,
      ]).toEqual([]);
    } finally {
      mend();
    }
  });

  test('a store that refuses the fold still folds the column, for this page only', () => {
    const mend = breaking('setItem');
    try {
      const hook = renderHook(() => useCollapsedColumns('u1', 'p1'));
      act(() => {
        hook.result.current.setCollapsed('doing', true);
      });
      expect([...hook.result.current.collapsed]).toEqual(['doing']);
    } finally {
      mend();
    }
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
