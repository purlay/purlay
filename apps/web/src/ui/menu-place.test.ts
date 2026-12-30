/** Where a menu the keys open stands: under its element, counted from the edge in sight of one wider than what it scrolls in. */
import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { boxInView } from './menu';

installDom();

afterEach(() => {
  document.body.replaceChildren();
});

/** A row at `x`, `width` wide, in a box from 336 to 1440 that scrolls sideways where `scrolls`. */
const rowIn = (x: number, width: number, scrolls: boolean): HTMLElement => {
  const holder = document.createElement('div');
  holder.style.overflowX = scrolls ? 'auto' : 'visible';
  holder.getBoundingClientRect = (): DOMRect => new DOMRect(336, 100, 1104, 700);
  Object.defineProperty(holder, 'clientWidth', { value: 1104 });
  Object.defineProperty(holder, 'scrollWidth', { value: 3000 });
  const row = document.createElement('div');
  row.getBoundingClientRect = (): DOMRect => new DOMRect(x, 200, width, 40);
  holder.append(row);
  document.body.append(holder);
  return row;
};

describe('the box a menu opens under by the keys', () => {
  test('begins at the edge in sight of a row that is scrolled under the navigation', () => {
    expect(boxInView(rowIn(-400, 3000, true))).toEqual({ x: 336, y: 200, width: 1104, height: 40 });
  });

  test('is the element’s own where nothing cuts it', () => {
    const own = { x: 500, y: 200, width: 100, height: 40 };
    expect(boxInView(rowIn(500, 100, true))).toEqual(own);
    expect(boxInView(rowIn(-400, 3000, false))).toEqual({ ...own, x: -400, width: 3000 });
  });
});
