/**
 * What a key reaches in a strip that slides is brought clear of its edges' fade; what a pointer presses is left under the finger.
 * The browser's own layout is the e2e test's (`page-tabs.e2e.ts`); here the places are given.
 */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { slideFocusIntoView } from './sliding-strip';

installDom();

const FADE = 40;

/** Where a strip 300 wide, slid to 100, stands once a part from `left` to `right` has the focus. */
const slidFor = (left: number, right: number, options: { readonly byKey: boolean }): number => {
  const view = render(
    <div
      role="group"
      style={{ scrollPaddingInlineStart: `${String(FADE)}px` }}
      onFocus={slideFocusIntoView}
    >
      <button type="button">Mine</button>
    </div>,
  );
  const strip = view.getByRole('group');
  const part = view.getByRole('button');
  strip.scrollLeft = 100;
  strip.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 300, 44);
  part.getBoundingClientRect = (): DOMRect => new DOMRect(left, 0, right - left, 44);
  Object.defineProperty(part, 'matches', {
    value: (selector: string): boolean => selector === ':focus-visible' && options.byKey,
  });
  part.focus();
  const { scrollLeft } = strip;
  view.unmount();
  return scrollLeft;
};

describe('a part of a strip that takes the focus', () => {
  test.each([
    ['past the end', 249, 363, 100 + 363 - (300 - FADE)],
    ['past the start', -43, 60, 100 - 43 - FADE],
    ['under the fade alone', 200, 280, 100 + 280 - (300 - FADE)],
    ['in clear view', 60, 200, 100],
    ['wider than the room: its start is shown', 80, 400, 100 + 80 - FADE],
  ])('by a key, %s', (_where, left, right, expected) => {
    expect(slidFor(left, right, { byKey: true })).toBe(expected);
  });

  test('by a press, the strip does not move from under the finger', () => {
    expect(slidFor(249, 363, { byKey: false })).toBe(100);
  });
});
