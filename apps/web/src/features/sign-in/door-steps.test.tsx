/**
 * The sign-in card's steps as they change (`door-steps.tsx`): the one that leaves is out of reach at once and gone when its
 * motion is over, the two slide the way the person goes, and under reduced motion they only cross in the calm fade.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { DoorSteps, type DoorStep } from './door-steps';

installDom();

const TOKENS = {
  '--duration-morph-out': '100ms',
  '--duration-step': '200ms',
  '--duration-calm': '100ms',
  '--easing-enter': 'ease-out',
  '--easing-exit': 'ease-in',
  '--easing-standard': 'ease',
  '--space-4': '16px',
};

interface Played {
  readonly step: string;
  readonly frames: readonly Record<string, string>[];
  readonly timing: KeyframeAnimationOptions;
  readonly finish: () => void;
}

let played: Played[] = [];
const realMatchMedia = window.matchMedia.bind(window);

/** The browser's animations, which the test DOM has none of: what was asked for is kept, and the test ends each. */
const withAnimations = (reduced: boolean): void => {
  for (const [name, value] of Object.entries(TOKENS)) {
    document.documentElement.style.setProperty(name, value);
  }
  Object.defineProperty(window.HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, frames: Record<string, string>[], timing: KeyframeAnimationOptions) {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      played.push({
        step: this.textContent,
        frames,
        timing,
        finish: () => {
          resolve(undefined);
        },
      });
      return { finished: promise, cancel: (): void => undefined };
    },
  });
  window.matchMedia = (query): MediaQueryList => {
    const list = realMatchMedia(query);
    if (query.includes('reduced-motion')) {
      Object.defineProperty(list, 'matches', { value: reduced });
    }
    return list;
  };
};

beforeEach(() => {
  played = [];
});

afterEach(() => {
  Reflect.deleteProperty(window.HTMLElement.prototype, 'animate');
  window.matchMedia = realMatchMedia;
  document.documentElement.removeAttribute('style');
});

const first: DoorStep = { key: 1, content: <p>first</p> };
const second: DoorStep = { key: 2, content: <p>second</p> };

const stepOf = (container: HTMLElement, words: string): HTMLElement | null =>
  [...container.querySelectorAll<HTMLElement>('[data-step]')].find(
    (step) => step.textContent === words,
  ) ?? null;

const finishAll = async (): Promise<void> => {
  await act(async () => {
    for (const one of played) one.finish();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('the steps of the sign-in card', () => {
  test('the first one is drawn still', () => {
    withAnimations(false);
    render(<DoorSteps step={first} back={false} />);
    expect(played).toEqual([]);
  });

  test.each([
    [false, '-16px', '16px'],
    [true, '16px', '-16px'],
  ] as const)('back: %s — one leaves and the other comes the same way', async (back, out, from) => {
    withAnimations(false);
    const view = render(<DoorSteps step={first} back={false} />);
    view.rerender(<DoorSteps step={second} back={back} />);
    const leaving = stepOf(view.container, 'first');
    expect(leaving?.hasAttribute('inert')).toBe(true);
    expect(stepOf(view.container, 'second')?.hasAttribute('inert')).toBe(false);
    const left = played.find((one) => one.step === 'first');
    const came = played.find((one) => one.step === 'second');
    expect(left?.frames.at(-1)).toEqual({ opacity: '0', transform: `translateX(${out})` });
    expect(left?.timing).toMatchObject({ duration: 100, easing: 'ease-in' });
    expect(came?.frames[0]).toEqual({ opacity: '0', transform: `translateX(${from})` });
    // The coming one starts when the leaving one is gone, so the two are never over each other.
    expect(came?.timing).toMatchObject({ duration: 200, delay: 100, easing: 'ease-out' });
    await finishAll();
    expect(stepOf(view.container, 'first')).toBeNull();
    expect(stepOf(view.container, 'second')).not.toBeNull();
  });

  test('under reduced motion they cross in the calm fade, and nothing moves', async () => {
    withAnimations(true);
    const view = render(<DoorSteps step={first} back={false} />);
    view.rerender(<DoorSteps step={second} back={false} />);
    expect(played).toHaveLength(2);
    for (const one of played) {
      expect(one.timing).toMatchObject({ duration: 100 });
      expect(one.timing.delay ?? 0).toBe(0);
      expect(one.frames.flatMap((frame) => Object.keys(frame))).not.toContain('transform');
      expect(one.frames.flatMap((frame) => Object.keys(frame))).toContain('opacity');
    }
    await finishAll();
    expect(stepOf(view.container, 'first')).toBeNull();
  });

  test('a browser that cannot animate changes the step at once', () => {
    withAnimations(false);
    Object.defineProperty(window.HTMLElement.prototype, 'animate', {
      configurable: true,
      value: undefined,
    });
    const view = render(<DoorSteps step={first} back={false} />);
    view.rerender(<DoorSteps step={second} back={false} />);
    expect(stepOf(view.container, 'first')).toBeNull();
    expect(stepOf(view.container, 'second')).not.toBeNull();
  });
});
