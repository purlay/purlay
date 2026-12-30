/** The one question of a device that is only touch, and that the stylesheet asks the same one. */
import { describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { installDom } from '../testing/dom';
import { isTouchOnly, TOUCH_ONLY_QUERY } from './touch-only';

installDom();

describe('a device that is only touch', () => {
  const answering = (matches: boolean, asked: string[]): typeof window.matchMedia =>
    ((query: string) => {
      asked.push(query);
      return { matches };
    }) as unknown as typeof window.matchMedia;

  test('is a coarse pointer that cannot hover', () => {
    const asked: string[] = [];
    const spy = spyOn(window, 'matchMedia').mockImplementation(answering(true, asked));
    try {
      expect(isTouchOnly()).toBe(true);
      expect(asked).toEqual(['(pointer: coarse) and (hover: none)']);
    } finally {
      spy.mockRestore();
    }
  });

  test('is not, where the pointer hovers', () => {
    const spy = spyOn(window, 'matchMedia').mockImplementation(answering(false, []));
    try {
      expect(isTouchOnly()).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  test('is not, where the page has no media queries at all', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Reflect.deleteProperty(window, 'matchMedia');
    try {
      expect(isTouchOnly()).toBe(false);
    } finally {
      if (descriptor !== undefined) Object.defineProperty(window, 'matchMedia', descriptor);
    }
  });

  test('is the line the stylesheet hides a key at', () => {
    const stylesheet = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    expect(stylesheet).toContain(`@custom-variant touch-only (@media ${TOUCH_ONLY_QUERY});`);
  });
});
