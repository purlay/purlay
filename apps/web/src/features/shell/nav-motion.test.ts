/**
 * The sidebar's motion under reduced motion (left menu v1 §7, D-376): what arrives fades in at its place and what leaves fades
 * out there, over the calm fade's length, opacity only; the page itself does not fade; and without the preference a motion
 * plays as it is asked.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { arrive, leave } from './nav-motion';

installDom();

interface Played {
  readonly keyframes: readonly Keyframe[];
  readonly options: KeyframeAnimationOptions;
}

/** An element that records what it is asked to play, and plays nothing. */
const anElement = (): { element: HTMLElement; played: Played[] } => {
  const element = document.createElement('div');
  const played: Played[] = [];
  element.animate = (keyframes, options): Animation => {
    played.push({
      keyframes: keyframes as Keyframe[],
      options: options as KeyframeAnimationOptions,
    });
    return new EventTarget() as Animation;
  };
  return { element, played };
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

const ASKED = { duration: 280, delay: 120, easing: 'ease-out' } as const;

beforeEach(() => {
  // As the stylesheet resolves them under reduced motion: every length 0 but the calm fade's.
  document.documentElement.style.setProperty('--duration-calm', '.12s');
  document.documentElement.style.setProperty('--easing-standard', 'ease');
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
  document.documentElement.style.removeProperty('--duration-calm');
  document.documentElement.style.removeProperty('--easing-standard');
});

describe('under reduced motion', () => {
  test('what arrives fades in at its place over the calm fade, with no slide and no wait', () => {
    preferring(true);
    const { element, played } = anElement();
    arrive(element, { opacity: 0, transform: 'translateX(16px)' }, ASKED);
    expect(played).toEqual([
      {
        keyframes: [
          { opacity: 0, transform: 'none' },
          { opacity: 1, transform: 'none' },
        ],
        options: { duration: 120, delay: 0, easing: 'ease', fill: 'backwards' },
      },
    ]);
  });

  test('what leaves fades out where it is, and is put away once it has', () => {
    preferring(true);
    const { element, played } = anElement();
    let done = false;
    leave(element, { opacity: 0, transform: 'translateX(-16px)' }, ASKED, () => {
      done = true;
    });
    expect(played).toEqual([
      {
        keyframes: [{ opacity: 0 }],
        options: { duration: 120, delay: 0, easing: 'ease', fill: 'forwards' },
      },
    ]);
    expect(done).toBe(false);
  });

  test('the page itself does not fade: it is drawn at its new place at once', () => {
    preferring(true);
    const { element, played } = anElement();
    arrive(element, { transform: 'translateX(248px)', opacity: 1 }, { ...ASKED, calm: 'still' });
    expect(played).toEqual([]);
  });
});

describe('without the preference', () => {
  test('a motion plays as it is asked', () => {
    preferring(false);
    const { element, played } = anElement();
    arrive(element, { opacity: 0, transform: 'translateX(16px)' }, ASKED);
    expect(played).toEqual([
      {
        keyframes: [
          { opacity: 0, transform: 'translateX(16px)' },
          { transform: 'none', opacity: 1 },
        ],
        options: { duration: 280, delay: 120, easing: 'ease-out', fill: 'backwards' },
      },
    ]);
  });
});
