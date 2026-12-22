/**
 * A moment (`moment.ts`, D-468): a layer over the page that takes no pointer and holds nothing up. It goes when its animations
 * have run, or at once on a press or a key (and a scroll, for one drawn over places on the page); one plays at a time; its length
 * is its token's; under reduced motion nothing is drawn.
 */
import { installDom } from '../testing/dom';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { anAnimation, holdingAnimations, withLessMotion } from '../testing/moments';
import { endMoment, momentPlaying, playMoment, standInFor, type MomentOptions } from './moment';

installDom();

afterEach(() => {
  endMoment();
});

const layer = (): Element | null => document.querySelector('.moment-layer');
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const options = (over: Partial<MomentOptions> = {}): MomentOptions => ({
  length: '--duration-moment-sign-in',
  anchored: false,
  ...over,
});

describe('a moment', () => {
  test('is drawn on a hidden layer over the page, which goes once its animations have run', async () => {
    const played = anAnimation();
    let restored = 0;
    playMoment(
      (stage) => {
        stage.sheet({ x: 50, y: 40 }, 20, 10);
        return [played.animation];
      },
      options({ restore: () => restored++ }),
    );
    expect(layer()?.getAttribute('aria-hidden')).toBe('true');
    const sheet = layer()?.querySelector('svg');
    expect([sheet?.style.left, sheet?.style.top, sheet?.style.width]).toEqual([
      '40px',
      '30px',
      '20px',
    ]);
    expect(momentPlaying()).toBe(true);
    played.finish();
    await settled();
    expect(layer()).toBeNull();
    expect(momentPlaying()).toBe(false);
    expect(restored).toBe(1);
  });

  test('takes its length from its token, however the stylesheet spells it', () => {
    const root = document.documentElement;
    const lengths: number[] = [];
    try {
      for (const spelt of ['680ms', '.68s', '']) {
        root.style.setProperty('--duration-moment-done', spelt);
        playMoment(
          (stage) => {
            lengths.push(stage.length);
            return [anAnimation().animation];
          },
          options({ length: '--duration-moment-done' }),
        );
      }
    } finally {
      root.style.removeProperty('--duration-moment-done');
    }
    expect(lengths).toEqual([680, 680, 0]);
  });

  test.each(['pointerdown', 'keydown', 'resize'])('a %s ends it at once', async (name) => {
    const played = anAnimation();
    let restored = 0;
    playMoment(() => [played.animation], options({ restore: () => restored++ }));
    window.dispatchEvent(new Event(name));
    expect(layer()).toBeNull();
    expect(played.cancelled()).toBe(true);
    expect(restored).toBe(1);
    await settled();
    expect(restored).toBe(1);
  });

  test('a scroll ends one drawn over places on the page, and not one that is not', () => {
    playMoment(() => [anAnimation().animation], options());
    window.dispatchEvent(new Event('scroll'));
    expect(layer()).not.toBeNull();
    playMoment(() => [anAnimation().animation], options({ anchored: true }));
    window.dispatchEvent(new Event('scroll'));
    expect(layer()).toBeNull();
  });

  test('a new one ends the one playing, whose own end does not end the new one', () => {
    const first = anAnimation();
    let restored = 0;
    const endFirst = playMoment(() => [first.animation], options({ restore: () => restored++ }));
    playMoment(() => [anAnimation().animation], options());
    expect(first.cancelled()).toBe(true);
    endFirst();
    expect(restored).toBe(1);
    expect(document.querySelectorAll('.moment-layer')).toHaveLength(1);
  });

  test('one that cannot be drawn is reported and leaves nothing, and the step it marks goes on', () => {
    const own = globalThis.reportError;
    const reported: unknown[] = [];
    globalThis.reportError = (error: unknown): void => {
      reported.push(error);
    };
    let restored = 0;
    const broken = new Error('no such easing');
    try {
      playMoment(
        () => {
          throw broken;
        },
        options({ restore: () => restored++ }),
      )();
    } finally {
      globalThis.reportError = own;
    }
    expect(reported).toEqual([broken]);
    expect(restored).toBe(1);
    expect(layer()).toBeNull();
    expect(momentPlaying()).toBe(false);
  });

  test('under reduced motion nothing is drawn', () => {
    withLessMotion(() => {
      let drawn = 0;
      playMoment(() => {
        drawn++;
        return [];
      }, options());
      expect(drawn).toBe(0);
      expect(layer()).toBeNull();
      expect(momentPlaying()).toBe(false);
    });
  });
});

describe('a stand-in', () => {
  let animations: ReturnType<typeof holdingAnimations>;
  beforeEach(() => {
    animations = holdingAnimations();
  });
  afterEach(() => {
    animations.stop();
  });

  test('is a still of what was moving: a step on its way out does not come back in it', () => {
    const card = document.createElement('div');
    card.innerHTML =
      '<div class="leaving" style="opacity: 0.2; transform: translateX(-9px)"></div><div class="coming"></div>';
    document.body.append(card);
    const leaving = card.querySelector('.leaving');
    if (!(leaving instanceof HTMLElement)) throw new Error('no step');
    // The test DOM has no animations: what one does to the look is the style read while it runs, and is not in the copy.
    class Running {
      readonly pseudoElement = null;
      readonly target = leaving;
    }
    class Transition {
      readonly transitionProperty = 'opacity';
    }
    const own = {
      KeyframeEffect: globalThis.KeyframeEffect,
      CSSTransition: globalThis.CSSTransition,
    };
    Object.assign(globalThis, { KeyframeEffect: Running, CSSTransition: Transition });
    card.getAnimations = (): Animation[] => [{ effect: new Running() } as unknown as Animation];
    const cloned = card.cloneNode.bind(card);
    card.cloneNode = (): Node => {
      const copy = cloned(true);
      if (copy instanceof Element) copy.querySelector('.leaving')?.removeAttribute('style');
      return copy;
    };
    try {
      const copy = standInFor(card, new DOMRect(0, 0, 10, 10));
      const twin = copy.querySelector<HTMLElement>('.leaving');
      expect([twin?.style.opacity, twin?.style.transform]).toEqual(['0.2', 'translateX(-9px)']);
      expect(copy.querySelector('.coming')?.getAttribute('style')).toBeNull();
      expect(copy.matches('[data-stand-in]')).toBe(true);
    } finally {
      Object.assign(globalThis, own);
      card.remove();
    }
  });

  test('copies the element where it was, with its fields’ values, and nothing a reader, a key or a link can reach', () => {
    const form = document.createElement('div');
    form.id = 'form';
    form.setAttribute('role', 'dialog');
    form.setAttribute('aria-modal', 'true');
    form.dataset['ideaPanel'] = '';
    form.innerHTML =
      '<label for="why">Why</label><textarea id="why"></textarea><button>Save</button>';
    document.body.append(form);
    const field = form.querySelector('textarea');
    if (field === null) throw new Error('no field');
    field.value = 'Müşteriler soruyor';
    const copy = standInFor(form, new DOMRect(10, 20, 300, 120));
    expect(copy.querySelector('textarea')?.value).toBe('Müşteriler soruyor');
    expect(copy.querySelectorAll('[id]')).toHaveLength(0);
    // What finds an open dialog or the panel by its marks finds the real one.
    expect(copy.matches('#form, [role="dialog"], [aria-modal], [data-idea-panel]')).toBe(false);
    expect(copy.inert).toBe(true);
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    expect([copy.style.position, copy.style.left, copy.style.top, copy.style.width]).toEqual([
      'fixed',
      '10px',
      '20px',
      '300px',
    ]);
    form.remove();
  });
});
