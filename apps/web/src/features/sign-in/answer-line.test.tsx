/**
 * The line an answer is said on (`answer-line.tsx`): a sentence taller than the line kept for it makes what is under it glide,
 * never jump, and only what is under it, and nothing glides where less motion is asked for or the window changed.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { AnswerLine } from './answer-line';

installDom();

let line = { width: 300, height: 20 };
let glided: { what: string; from: string; timing: KeyframeAnimationOptions }[] = [];
let reduced = false;
const realMatchMedia = window.matchMedia.bind(window);
const prototype = window.HTMLElement.prototype;

/** The test DOM lays nothing out: the line is as tall as the test says, and each part's place is written on it. */
const onPrototype = (name: string, descriptor: PropertyDescriptor): void => {
  Object.defineProperty(prototype, name, { configurable: true, ...descriptor });
};

beforeEach(() => {
  line = { width: 300, height: 20 };
  glided = [];
  reduced = false;
  document.documentElement.style.setProperty('--duration-layout', '200ms');
  onPrototype('offsetWidth', { get: () => line.width });
  onPrototype('offsetHeight', { get: () => line.height });
  onPrototype('getBoundingClientRect', {
    value(this: HTMLElement) {
      return new DOMRect(0, Number(this.dataset['top'] ?? 100), line.width, line.height);
    },
  });
  onPrototype('animate', {
    value(this: HTMLElement, frames: { transform: string }[], timing: KeyframeAnimationOptions) {
      glided.push({ what: this.textContent, from: frames[0]?.transform ?? '', timing });
    },
  });
  window.matchMedia = (query): MediaQueryList => {
    const list = realMatchMedia(query);
    if (query.includes('reduced-motion')) {
      Object.defineProperty(list, 'matches', { value: reduced });
    }
    return list;
  };
});

afterEach(() => {
  for (const name of ['offsetWidth', 'offsetHeight', 'getBoundingClientRect', 'animate']) {
    Reflect.deleteProperty(prototype, name);
  }
  window.matchMedia = realMatchMedia;
  document.documentElement.removeAttribute('style');
});

const step = (words: string | null): React.JSX.Element => (
  <div data-step="">
    <AnswerLine id="answer" words={words} />
    <p data-glides="" data-top="200">
      under
    </p>
    <p data-glides="" data-top="50">
      beside
    </p>
  </div>
);

const sayTwoLines = (width = 300): void => {
  const view = render(step(null));
  line = { width, height: 40 };
  view.rerender(step('a sentence of two lines'));
};

describe('an answer taller than its line', () => {
  test('what is under it glides from where it stood, and what stands beside it does not', () => {
    sayTwoLines();
    expect(glided).toEqual([
      { what: 'under', from: 'translateY(-20px)', timing: { duration: 200, easing: 'ease' } },
    ]);
  });

  test('nothing glides under reduced motion', () => {
    reduced = true;
    sayTwoLines();
    expect(glided).toEqual([]);
  });

  test('nothing glides for a window of another width', () => {
    sayTwoLines(250);
    expect(glided).toEqual([]);
  });

  test('a sentence that fits its line moves nothing', () => {
    const view = render(step(null));
    view.rerender(step('short'));
    expect(glided).toEqual([]);
  });
});
