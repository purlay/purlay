import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { cleanup, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { edgePull, useEdgeScroll, type Carried, type EdgeScrollOptions } from './use-edge-scroll';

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
    options?: EdgeScrollOptions,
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
        useEdgeScroll(
          ref,
          carried,
          () => {
            told += 1;
          },
          options,
        );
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
    const view = carry(element, { x: 400, y: 50, fromX: 200, fromY: 50 });
    run();
    expect(element.scrollLeft).toBe(48);
    expect(view.told()).toBe(2);
    view.rerender({ carried: null });
    expect(frames.size).toBe(0);
    frame(75);
    expect(element.scrollLeft).toBe(48);
  });

  test('says it too where something else scrolled it, and once more at rest, the pointer still', () => {
    const element = scroller();
    const view = carry(element, { x: 200, y: 50, fromX: 200, fromY: 50 });
    // Before the first frame, as a browser may that brings a pointer outside the window into sight.
    element.scrollLeft = 404;
    frame(0);
    expect(view.told()).toBe(1);
    // What was drawn for the last place may have moved what is under the pointer: asked once more, then no more.
    frame(16);
    expect(view.told()).toBe(2);
    frame(32);
    frame(48);
    expect(view.told()).toBe(2);
    expect(element.scrollLeft).toBe(404);
  });

  test('pulls nothing picked up by an edge until the pointer comes toward that edge', () => {
    const element = scroller(2000, 500);
    const view = carry(element, { x: 20, y: 50, fromX: 20, fromY: 50 });
    view.rerender({ carried: { x: 17, y: 90, fromX: 20, fromY: 50 } });
    run();
    expect(element.scrollLeft).toBe(500);
    // Away and back: it has now come toward the edge.
    view.rerender({ carried: { x: 200, y: 50, fromX: 20, fromY: 50 } });
    view.rerender({ carried: { x: 20, y: 50, fromX: 20, fromY: 50 } });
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
    carry(element, { x, y: 50, fromX, fromY: 50 });
    run();
    const moved = Math.sign(element.scrollLeft - 500);
    expect(moved).toBe({ still: 0, back: -1, on: 1 }[goes] ?? Number.NaN);
  });

  test.each([
    ['above', -1],
    ['below', 101],
  ])('pulls nothing while the pointer is %s it', (_side, y) => {
    const element = scroller();
    carry(element, { x: 400, y, fromX: 200, fromY: 50 });
    run();
    expect(element.scrollLeft).toBe(0);
  });

  describe('one that goes down too', () => {
    /** 400 wide and 300 high, 2000 of it to go down, with what is held 60 tall over its top. */
    function tall(): HTMLElement {
      const element = scroller(400);
      Object.defineProperties(element, {
        clientHeight: { value: 300 },
        scrollHeight: { value: 2000 },
      });
      element.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 400, 300);
      element.scrollTop = 500;
      return element;
    }
    const down = { down: (): number => 60 };

    test.each([
      ['at its foot goes on down', 300, 1],
      ['under what is held over its top goes back up', 60, -1],
      ['in the middle stays', 180, 0],
    ])('held %s', (_where, y, goes) => {
      const element = tall();
      const view = carry(element, { x: 200, y, fromX: 200, fromY: 170 }, down);
      run();
      expect(Math.sign(element.scrollTop - 500)).toBe(goes);
      expect(view.told() > 0).toBe(goes !== 0);
      expect(element.scrollLeft).toBe(0);
    });

    test('beside it, or not asked to, goes nowhere', () => {
      const beside = tall();
      carry(beside, { x: 401, y: 300, fromX: 200, fromY: 170 }, down);
      const sideways = tall();
      carry(sideways, { x: 200, y: 300, fromX: 200, fromY: 170 });
      run();
      expect([beside.scrollTop, sideways.scrollTop]).toEqual([500, 500]);
    });
  });

  test('pulls nothing whose content fits', () => {
    const element = scroller(400);
    const view = carry(element, { x: 400, y: 50, fromX: 200, fromY: 50 });
    run();
    expect(view.told()).toBe(0);
    expect(element.scrollLeft).toBe(0);
  });

  test('stays where it is while the pointer is in the middle, and asks for no frame once gone', () => {
    const element = scroller();
    const view = carry(element, { x: 200, y: 50, fromX: 100, fromY: 50 });
    run();
    expect(element.scrollLeft).toBe(0);
    view.unmount();
    expect(frames.size).toBe(0);
  });
});
