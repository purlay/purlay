import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { cleanup, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { edgePull, useEdgeScroll, type Carried } from './use-edge-scroll';

installDom();

describe('edgePull', () => {
  test('is nothing away from the edges, grows toward one, and is full at it and beyond', () => {
    expect(edgePull(500, 100, 900)).toBe(0);
    expect(edgePull(876, 100, 900)).toBe(0.5);
    expect(edgePull(900, 100, 900)).toBe(1);
    expect(edgePull(1400, 100, 900)).toBe(1);
    expect(edgePull(124, 100, 900)).toBe(-0.5);
    expect(edgePull(0, 100, 900)).toBe(-1);
  });
});

describe('useEdgeScroll', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let spies: Mock<(...args: never[]) => unknown>[] = [];
  let next = 0;
  beforeEach(() => {
    frames.clear();
    spies = [
      spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) => {
        frames.set(++next, run);
        return next;
      }),
      spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
        frames.delete(id);
      }),
    ];
  });
  afterEach(() => {
    cleanup();
    for (const spy of spies) spy.mockRestore();
  });

  /** Every frame asked for is run at `now`. */
  const frame = (now: number): void => {
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(now);
  };

  /** 400 wide and 100 high, with `content` wide inside it, scrolled to `from`. */
  function scroller(content = 2000, from = 0): HTMLElement {
    const element = document.createElement('div');
    Object.defineProperties(element, {
      clientWidth: { value: 400 },
      scrollWidth: { value: content },
    });
    element.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 400, 100);
    element.scrollLeft = from;
    return element;
  }

  /** The hook over `element`, carried as `first` and then as each rerender says. */
  function carry(
    element: HTMLElement,
    first: Carried | null,
  ): {
    readonly rerender: (props: { carried: Carried | null }) => void;
    readonly unmount: () => void;
    readonly told: () => number;
  } {
    let told = 0;
    // One ref across renders, as a component's own is.
    const ref = { current: element };
    const view = renderHook(
      ({ carried }: { carried: Carried | null }) => {
        useEdgeScroll(ref, carried, () => {
          told += 1;
        });
      },
      { initialProps: { carried: first } },
    );
    return { rerender: view.rerender, unmount: view.unmount, told: () => told };
  }

  const run = (): void => {
    frame(0);
    frame(25);
    frame(50);
  };

  test('goes on while the pointer is held still at an edge, says each move, and stops when nothing is carried', () => {
    const element = scroller();
    const view = carry(element, { x: 400, y: 50, fromX: 200 });
    run();
    expect(element.scrollLeft).toBe(48);
    expect(view.told()).toBe(2);
    view.rerender({ carried: null });
    expect(frames.size).toBe(0);
    frame(75);
    expect(element.scrollLeft).toBe(48);
  });

  test('pulls nothing picked up by an edge until the pointer comes toward that edge', () => {
    const element = scroller(2000, 500);
    const view = carry(element, { x: 20, y: 50, fromX: 20 });
    view.rerender({ carried: { x: 17, y: 90, fromX: 20 } });
    run();
    expect(element.scrollLeft).toBe(500);
    // Away and back: it has now come toward the edge.
    view.rerender({ carried: { x: 200, y: 50, fromX: 20 } });
    view.rerender({ carried: { x: 20, y: 50, fromX: 20 } });
    frame(75);
    expect(element.scrollLeft).toBeLessThan(500);
  });

  // The zone is 48 wide at each side of the 400; a thing picked up in one must come 24 toward that edge, from outside 8.
  test.each([
    ['in the left zone, 23 toward it', 40, 17, 'still'],
    ['in the left zone, 24 toward it', 40, 16, 'back'],
    ['in the right zone, 23 toward it', 360, 383, 'still'],
    ['in the right zone, 24 toward it', 360, 384, 'on'],
    ['outside the left zone, 10 into it', 50, 40, 'back'],
    ['outside the right zone, 10 into it', 350, 360, 'on'],
  ])('picked up %s', (_case, fromX, x, goes) => {
    const element = scroller(2000, 500);
    carry(element, { x, y: 50, fromX });
    run();
    const moved = Math.sign(element.scrollLeft - 500);
    expect(moved).toBe({ still: 0, back: -1, on: 1 }[goes] ?? Number.NaN);
  });

  test.each([
    ['above', -1],
    ['below', 101],
  ])('pulls nothing while the pointer is %s it', (_side, y) => {
    const element = scroller();
    carry(element, { x: 400, y, fromX: 200 });
    run();
    expect(element.scrollLeft).toBe(0);
  });

  test('pulls nothing whose content fits', () => {
    const element = scroller(400);
    const view = carry(element, { x: 400, y: 50, fromX: 200 });
    run();
    expect(view.told()).toBe(0);
    expect(element.scrollLeft).toBe(0);
  });

  test('stays where it is while the pointer is in the middle, and asks for no frame once gone', () => {
    const element = scroller();
    const view = carry(element, { x: 200, y: 50, fromX: 100 });
    run();
    expect(element.scrollLeft).toBe(0);
    view.unmount();
    expect(frames.size).toBe(0);
  });
});
