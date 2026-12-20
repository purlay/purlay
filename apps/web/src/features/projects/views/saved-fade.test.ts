/**
 * A saved cell's fade (`saved-fade.ts`, the table spec §7): the attribute that starts it, gone when its own animation ends and
 * not when one of the cell's others does; a second save while it fades keeps it on, to start it over.
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { fadeSaved } from './saved-fade';

installDom();

const ended = (target: Element, animationName: string): void => {
  target.dispatchEvent(new AnimationEvent('animationend', { animationName, bubbles: true }));
};

describe('a saved cell’s fade', () => {
  test('starts on the cell and is taken away when its own animation ends', () => {
    const cell = document.createElement('div');
    fadeSaved(cell);
    expect(cell.hasAttribute('data-saved')).toBe(true);
    ended(cell, 'cell-saved');
    expect(cell.hasAttribute('data-saved')).toBe(false);
  });

  test('outlasts another animation ending in the cell, its own or a pill’s inside it', () => {
    const cell = document.createElement('div');
    const pill = document.createElement('span');
    cell.append(pill);
    fadeSaved(cell);
    ended(cell, 'pop-in');
    ended(pill, 'cell-saved');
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

  test('a row no longer drawn has no cell to fade', () => {
    expect(() => {
      fadeSaved(null);
      fadeSaved(undefined);
    }).not.toThrow();
  });
});
