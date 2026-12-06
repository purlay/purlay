import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { renderApp } from '../testing/render';
import { useReducedMotion } from './reduced-motion';
import { movementClass, parseDuration } from './motion';

installDom();

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

const Probe = (): React.JSX.Element => <p>{useReducedMotion() ? 'still' : 'moving'}</p>;

describe('the wizard’s motion', () => {
  test('plays a movement’s class, and none under reduced motion', () => {
    expect(movementClass('step-in', false)).toBe('animate-step-in');
    expect(movementClass('step-back', false)).toBe('animate-step-back');
    expect(movementClass('mark-settle', false)).toBe('animate-mark-settle');
    expect(movementClass('nudge', false)).toBe('animate-nudge');
    expect(movementClass('nudge', true)).toBe('');
  });

  test('a panel slides in and out, a dropped thing settles, a refused change moves back; none under reduced motion (D-366)', () => {
    expect(movementClass('panel-in', false)).toBe('animate-panel-in');
    expect(movementClass('panel-out', false)).toBe('animate-panel-out');
    expect(movementClass('settle', false)).toBe('animate-settle');
    expect(movementClass('move-back', false)).toBe('animate-move-back');
    for (const movement of ['panel-in', 'panel-out', 'settle', 'move-back'] as const)
      expect(movementClass(movement, true)).toBe('');
  });

  test('follows the preference when it changes while the screen is open, and stops listening when it closes', async () => {
    let matches = false;
    const listeners = new Set<() => void>();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        get matches(): boolean {
          return matches;
        },
        addEventListener: (_: string, fn: () => void): void => {
          listeners.add(fn);
        },
        removeEventListener: (_: string, fn: () => void): void => {
          listeners.delete(fn);
        },
      }),
    });
    const view = await renderApp(<Probe />);
    expect(view.getByText('moving')).toBeDefined();
    expect(listeners.size).toBe(1);
    matches = true;
    act(() => {
      for (const notify of listeners) notify();
    });
    expect(view.getByText('still')).toBeDefined();
    view.unmount();
    expect(listeners.size).toBe(0);
  });
});

describe('a CSS time', () => {
  // The built stylesheet spells a token's `280ms` as `.28s`: a script that reads a length off a token reads its unit too.
  test.each([
    ['120ms', 120],
    ['0ms', 0],
    [' 0.12s ', 120],
    ['.28s', 280],
    ['1s', 1000],
    ['.5s', 500],
    ['', 0],
    ['fast', 0],
    ['120', 0],
    ['-5ms', 0],
  ])('%j is %d ms', (value, ms) => {
    expect(parseDuration(value)).toBe(ms);
  });
});
