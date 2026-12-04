/**
 * A layout move played by FLIP (`UX.md` §9, D-366): measured first, the layout changed, measured last, and the difference
 * animated on `transform` alone with the Web Animations API, so nothing is left on the element once it is done; interrupted, a
 * move starts from where the element is drawn now; under reduced motion nothing moves.
 */
import { describe, expect, test } from 'bun:test';
import { captureBoxes, layoutMotion, playFlip } from './flip';

interface Played {
  readonly keyframes: readonly Keyframe[];
  readonly options: KeyframeAnimationOptions;
  cancelled: boolean;
}

/** An element whose box the test sets, and whose animations it records. */
const anElement = (): { element: HTMLElement; box: { x: number; y: number }; played: Played[] } => {
  const box = { x: 0, y: 0 };
  const played: Played[] = [];
  const style: Record<string, string> = {};
  const element = {
    style,
    getBoundingClientRect: () =>
      ({ left: box.x, top: box.y, width: 100, height: 32, x: box.x, y: box.y }) as DOMRect,
    animate: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      const record: Played = { keyframes, options, cancelled: false };
      played.push(record);
      return {
        cancel: () => {
          record.cancelled = true;
        },
      } as unknown as Animation;
    },
  } as unknown as HTMLElement;
  return { element, box, played };
};

const MOTION = { duration: 240, easing: 'var(--easing-spring)', reduced: false } as const;

describe('a layout move', () => {
  test('goes from the old box to the new one by transform only, and leaves no style on the element', () => {
    const { element, box, played } = anElement();
    box.y = 120;
    const first = captureBoxes([element]);
    box.y = 40;
    box.x = 8;
    playFlip(first, MOTION);
    expect(played).toHaveLength(1);
    expect(played[0]?.keyframes).toEqual([
      { transform: 'translate(-8px, 80px)' },
      { transform: 'none' },
    ]);
    expect(played[0]?.keyframes.every((frame) => Object.keys(frame).join() === 'transform')).toBe(
      true,
    );
    expect(played[0]?.options).toEqual({ duration: 240, easing: 'var(--easing-spring)' });
    expect(Object.keys(element.style)).toEqual([]);
  });

  test('an element that did not move is not animated', () => {
    const { element, played } = anElement();
    playFlip(captureBoxes([element]), MOTION);
    expect(played).toEqual([]);
  });

  test('interrupted, the running move is cancelled and the next starts from where the element is drawn', () => {
    const { element, box, played } = anElement();
    box.y = 100;
    const first = captureBoxes([element]);
    box.y = 0;
    playFlip(first, MOTION);
    // Half way: drawn at 50, its layout box still at 0. The person sorts again; it is to go to 200.
    box.y = 50;
    const mid = captureBoxes([element]);
    box.y = 200;
    playFlip(mid, MOTION);
    expect(played).toHaveLength(2);
    expect(played[0]?.cancelled).toBe(true);
    expect(played[1]?.keyframes[0]).toEqual({ transform: 'translate(0px, -150px)' });
  });

  test('under reduced motion nothing is animated: the element is where it is', () => {
    const { element, box, played } = anElement();
    box.y = 120;
    const first = captureBoxes([element]);
    box.y = 0;
    expect(playFlip(first, { ...MOTION, reduced: true })).toEqual([]);
    expect(played).toEqual([]);
  });

  test('plays on the layout tokens as the page resolves them, and is still under reduced motion', () => {
    const style = new Map([
      ['--duration-layout', ' 240ms'],
      ['--easing-spring', ' linear(0, 1.05 60%, 1)'],
    ]);
    const read = (name: string): string => style.get(name) ?? '';
    expect(layoutMotion(false, read)).toEqual({
      duration: 240,
      easing: 'linear(0, 1.05 60%, 1)',
      reduced: false,
    });
    expect(layoutMotion(true, read).reduced).toBe(true);
    // The built stylesheet spells `240ms` as `.24s`: read as a bare number it would play in a quarter of a millisecond.
    expect(
      layoutMotion(false, (name) => (name === '--duration-layout' ? '.24s' : '')).duration,
    ).toBe(240);
    // A page with no tokens (a test's) moves on nothing rather than on a curve the API refuses.
    expect(layoutMotion(false, () => '')).toEqual({
      duration: 0,
      easing: 'linear',
      reduced: false,
    });
  });
});
