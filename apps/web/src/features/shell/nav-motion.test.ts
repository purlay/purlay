/**
 * The sidebar's motion under reduced motion (left menu v1 §7, D-376): what arrives fades in at its place and what leaves fades
 * out there, over the calm fade's length, opacity only; the page itself does not fade; and without the preference a motion
 * plays as it is asked.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { arrive, freeze, leave, navMotion, shiftX, shiftY } from './nav-motion';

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

  test('what arrives part drawn (a change turned back) fades in from there, not from nothing', () => {
    preferring(true);
    const { element, played } = anElement();
    arrive(element, { opacity: 0.6, transform: 'translateY(-3px)' }, ASKED);
    expect(played[0]?.keyframes[0]).toEqual({ opacity: 0.6, transform: 'none' });
    // Asked to start fully drawn, a fade still starts from nothing: such a start is a slide's, not a part-drawn element's.
    arrive(element, { opacity: 1, transform: 'translateX(16px)' }, ASKED);
    expect(played[1]?.keyframes[0]).toEqual({ opacity: 0, transform: 'none' });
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

/** An element whose motions can be finished by the test, and which records whether each was cancelled. */
const aPlayingElement = (): {
  element: HTMLElement;
  played: Played[];
  finish: () => void;
  cancelled: () => number;
} => {
  const element = document.createElement('div');
  const played: Played[] = [];
  const running: EventTarget[] = [];
  let cancels = 0;
  element.animate = (keyframes, options): Animation => {
    played.push({
      keyframes: keyframes as Keyframe[],
      options: options as KeyframeAnimationOptions,
    });
    const animation = Object.assign(new EventTarget(), {
      cancel: (): void => {
        cancels += 1;
      },
    });
    running.push(animation);
    return animation as unknown as Animation;
  };
  return {
    element,
    played,
    finish: (): void => {
      for (const animation of running.splice(0)) animation.dispatchEvent(new Event('finish'));
    },
    cancelled: () => cancels,
  };
};

describe('without the preference', () => {
  test('a motion interrupted where it was drawn goes on from there, and leaves nothing on the element once over', () => {
    preferring(false);
    const { element, played, finish } = aPlayingElement();
    // What `freeze` wrote when it stopped the motion before.
    element.style.transform = 'translateX(40px)';
    element.style.opacity = '0.5';
    arrive(element, { opacity: 0, transform: 'translateX(248px)' }, ASKED);
    expect(played.map((each) => each.keyframes)).toEqual([[{ transform: 'none', opacity: 1 }]]);
    expect(element.style.transform).toBe('translateX(40px)');
    finish();
    expect(element.style.transform).toBe('');
    expect(element.style.opacity).toBe('');
  });

  test('what leaves is held away until its motion ends, then put away, cancelled and cleared', () => {
    preferring(false);
    const { element, played, finish, cancelled } = aPlayingElement();
    element.style.opacity = '0.5';
    let done = 0;
    leave(element, { transform: 'translateX(-248px)' }, ASKED, () => {
      done += 1;
    });
    expect(played).toEqual([
      {
        keyframes: [{ transform: 'translateX(-248px)' }],
        options: { duration: 280, delay: 120, easing: 'ease-out', fill: 'forwards' },
      },
    ]);
    expect(done).toBe(0);
    finish();
    expect(done).toBe(1);
    expect(cancelled()).toBe(1);
    expect(element.style.opacity).toBe('');
  });

  test('a leave with no length is put away at once, and what an interrupted motion wrote is cleared', () => {
    preferring(false);
    const { element, played } = aPlayingElement();
    element.style.transform = 'translateX(12px)';
    let done = 0;
    leave(element, { transform: 'translateX(-248px)' }, { ...ASKED, duration: 0 }, () => {
      done += 1;
    });
    expect(played).toEqual([]);
    expect(done).toBe(1);
    expect(element.style.transform).toBe('');
  });

  test('a leave with nothing to move still says it is done', () => {
    preferring(false);
    let done = 0;
    leave(null, { transform: 'translateX(-248px)' }, ASKED, () => {
      done += 1;
    });
    expect(done).toBe(1);
  });

  test('freezing stops this module’s motions where they are drawn and leaves the stylesheet’s own alone', () => {
    const log: string[] = [];
    const motion = (name: string, extra: Record<string, unknown> = {}): Animation =>
      ({
        ...extra,
        commitStyles: (): void => {
          log.push(`${name} committed`);
          if (name === 'gone') throw new Error('not rendered');
        },
        cancel: (): void => {
          log.push(`${name} cancelled`);
        },
      }) as unknown as Animation;
    const asked: (GetAnimationsOptions | undefined)[] = [];
    const root = document.createElement('div');
    root.getAnimations = (options): Animation[] => {
      asked.push(options);
      return [
        motion('slide'),
        motion('shimmer', { animationName: 'shimmer' }),
        motion('hover', { transitionProperty: 'opacity' }),
        motion('gone'),
      ];
    };
    freeze([null, root], false);
    expect(asked).toEqual([{ subtree: false }]);
    // An element no longer rendered cannot take its values, and is still stopped.
    expect(log).toEqual(['slide committed', 'slide cancelled', 'gone committed', 'gone cancelled']);
    freeze([root]);
    expect(asked.at(-1)).toEqual({ subtree: true });
  });

  test('a shift is spelled as the CSS translation of that many pixels, either way', () => {
    expect(shiftX(-248)).toBe('translateX(-248px)');
    expect(shiftY(4.5)).toBe('translateY(4.5px)');
  });

  test('with no document to read the tokens from (before a page exists), lengths are zero and curves the defaults', () => {
    const page = globalThis.document;
    Reflect.deleteProperty(globalThis, 'document');
    try {
      expect(typeof document).toBe('undefined');
      expect(navMotion()).toEqual({
        module: 0,
        layout: 0,
        pageDelay: 0,
        pageIn: 0,
        moduleShift: 0,
        rise: 0,
        countLift: 0,
        exit: 0,
        arrive: 0,
        placeRise: 0,
        standard: 'ease',
        enter: 'ease-out',
        exitEasing: 'ease-in',
      });
    } finally {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: page,
      });
    }
  });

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
