import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { overshoot, revealFocused } from './reveal';

installDom();

describe('how far a scroller moves to show a focused control whole', () => {
  const edge = { left: 100, right: 500 };

  test('not at all when the control and its ring lie inside', () => {
    expect(overshoot(edge, { left: 104, right: 496 }, 4)).toBe(0);
  });

  test('forward by what the ring passes the right edge, back by what it passes the left one', () => {
    expect(overshoot(edge, { left: 450, right: 520 }, 4)).toBe(24);
    expect(overshoot(edge, { left: 60, right: 140 }, 4)).toBe(-44);
  });

  test('a control wholly past the edge is brought in too', () => {
    expect(overshoot(edge, { left: 600, right: 690 }, 2)).toBe(192);
  });
});

describe('a control the keyboard focused inside a scroller', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  const boxOf = (left: number, right: number): DOMRect => new DOMRect(left, 0, right - left, 20);

  /** A scroller 100..500 wide holding one control at `left..right`, whose focus the keyboard (or not) made. */
  const scene = (
    left: number,
    right: number,
    visibleFocus: boolean,
  ): { readonly scroller: HTMLElement; readonly control: HTMLButtonElement } => {
    const scroller = document.createElement('div');
    const control = document.createElement('button');
    scroller.append(control);
    document.body.append(scroller);
    scroller.getBoundingClientRect = (): DOMRect => boxOf(100, 500);
    control.getBoundingClientRect = (): DOMRect => boxOf(left, right);
    control.style.outlineWidth = '2px';
    control.style.outlineOffset = '2px';
    Object.defineProperty(control, 'matches', {
      value: (selector: string): boolean => selector === ':focus-visible' && visibleFocus,
    });
    return { scroller, control };
  };

  test('is scrolled into view, ring and all, when it sits cut at the right edge', () => {
    const { scroller, control } = scene(450, 520, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control);
    expect(scrolled).toHaveBeenCalledWith({ left: 24, behavior: 'smooth' });
  });

  test('rounds fractional travel outward so a whole ring clears the edge', () => {
    const { scroller, control } = scene(450, 520.75, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control);
    expect(scrolled).toHaveBeenCalledWith({ left: 25, behavior: 'smooth' });
  });

  test('is scrolled back when it sits cut at the left edge', () => {
    const { scroller, control } = scene(60, 140, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control);
    expect(scrolled).toHaveBeenCalledWith({ left: -44, behavior: 'smooth' });
  });

  test('counts a fade over the scroller’s right end as out of view', () => {
    const { scroller, control } = scene(400, 480, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control, { fadeRight: 40 });
    expect(scrolled).toHaveBeenCalledWith({ left: 24, behavior: 'smooth' });
  });

  test('is left where it is when it is whole in view', () => {
    const { scroller, control } = scene(200, 300, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control);
    expect(scrolled).not.toHaveBeenCalled();
  });

  test('is left alone when a pointer, not the keyboard, focused it', () => {
    const { scroller, control } = scene(450, 520, false);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, control);
    expect(scrolled).not.toHaveBeenCalled();
  });

  test('is scrolled at once under reduced motion', () => {
    const { scroller, control } = scene(450, 520, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    const media = spyOn(globalThis, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query.includes('reduce') }) as MediaQueryList,
    );
    try {
      revealFocused(scroller, control);
    } finally {
      media.mockRestore();
    }
    expect(scrolled).toHaveBeenCalledWith({ left: 24, behavior: 'auto' });
  });

  test('a target that is not an element is ignored', () => {
    const { scroller } = scene(450, 520, true);
    const scrolled = spyOn(scroller, 'scrollBy').mockImplementation(() => undefined);
    revealFocused(scroller, new EventTarget());
    expect(scrolled).not.toHaveBeenCalled();
  });
});
