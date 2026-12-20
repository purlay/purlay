/**
 * A saved cell's fade (`saved-fade.ts`, the table spec §7): the attribute that starts it, gone when its own animation ends or
 * is cut off and not when one of the cell's others does; a second save while it fades keeps it on, to start it over; under
 * reduced motion no cell is marked.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { fadeSaved } from './saved-fade';

installDom();

const ended = (
  target: Element,
  animationName: string,
  type: 'animationend' | 'animationcancel' = 'animationend',
): void => {
  target.dispatchEvent(new AnimationEvent(type, { animationName, bubbles: true }));
};

const preferring = (reduce: boolean): void => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string): Pick<MediaQueryList, 'matches'> & Record<string, unknown> => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    }),
  });
};

afterEach(() => {
  preferring(false);
});

describe('a saved cell’s fade', () => {
  test('starts on the cell and is taken away when its own animation ends', () => {
    const cell = document.createElement('div');
    fadeSaved(cell);
    expect(cell.hasAttribute('data-saved')).toBe(true);
    ended(cell, 'cell-saved');
    expect(cell.hasAttribute('data-saved')).toBe(false);
  });

  test('is taken away when its animation is cut off, so a row shown again does not play it twice', () => {
    const cell = document.createElement('div');
    fadeSaved(cell);
    ended(cell, 'cell-saved', 'animationcancel');
    expect(cell.hasAttribute('data-saved')).toBe(false);
  });

  test('outlasts another animation ending in the cell, its own or a pill’s inside it', () => {
    const cell = document.createElement('div');
    const pill = document.createElement('span');
    cell.append(pill);
    fadeSaved(cell);
    ended(cell, 'pop-in');
    ended(pill, 'cell-saved');
    ended(pill, 'cell-saved', 'animationcancel');
    expect(cell.hasAttribute('data-saved')).toBe(true);
  });

  test('a second save while it fades keeps it on, and one end takes it away', () => {
    const cell = document.createElement('div');
    fadeSaved(cell);
    fadeSaved(cell);
    expect(cell.hasAttribute('data-saved')).toBe(true);
    ended(cell, 'cell-saved');
    expect(cell.hasAttribute('data-saved')).toBe(false);
  });

  test('under reduced motion no cell is marked', () => {
    preferring(true);
    const cell = document.createElement('div');
    fadeSaved(cell);
    expect(cell.hasAttribute('data-saved')).toBe(false);
  });

  test('a row no longer drawn has no cell to fade', () => {
    expect(() => {
      fadeSaved(null);
      fadeSaved(undefined);
    }).not.toThrow();
  });
});
