/** The signs of more at a list's edges (D-466): a part of a menu that scrolls by itself has its own (D-516). */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { SCROLLS_ITEMS, ScrollCues } from './scroll-cues';

installDom();

/** A part 200 high of 600, as the browser would measure it: the test's page has no layout. */
const partOf = (container: HTMLElement): HTMLElement => {
  const part = container.querySelector<HTMLElement>(`[${SCROLLS_ITEMS}]`);
  if (part === null) throw new Error('no part');
  Object.defineProperties(part, {
    clientHeight: { value: 200 },
    scrollHeight: { value: 600 },
  });
  return part;
};
const signs = (part: HTMLElement): readonly Element[] => [...part.querySelectorAll('svg')];

describe('a part that scrolls by itself', () => {
  test('says at each edge that there is more, and a press on the sign goes half a part on', () => {
    const { container } = render(
      <div role="menu">
        <div {...{ [SCROLLS_ITEMS]: '' }}>
          <ScrollCues>
            <p>Sürüm</p>
          </ScrollCues>
        </div>
      </div>,
    );
    const part = partOf(container);
    const scrolled = (): void => {
      act(() => {
        fireEvent.scroll(part);
      });
    };
    scrolled();
    expect(signs(part)).toHaveLength(1);
    const press = (at: number): void => {
      const sign = signs(part)[at];
      if (sign === undefined) throw new Error('no sign');
      fireEvent.click(sign);
      scrolled();
    };
    press(0);
    expect(part.scrollTop).toBe(100);
    expect(signs(part)).toHaveLength(2);
    press(0);
    expect(part.scrollTop).toBe(0);
    expect(signs(part)).toHaveLength(1);
  });
});
