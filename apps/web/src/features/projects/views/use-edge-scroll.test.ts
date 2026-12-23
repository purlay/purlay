import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { cleanup, renderHook } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { edgePull, useEdgeScroll } from './use-edge-scroll';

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

  /** 400 wide, with `content` wide inside it. */
  const scroller = (content = 2000): HTMLElement => {
    const element = document.createElement('div');
    Object.defineProperties(element, {
      clientWidth: { value: 400 },
      scrollWidth: { value: content },
    });
    element.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 400, 100);
    return element;
  };

  test('goes on while the pointer is held still at an edge, says each move, and stops when nothing is carried', () => {
    const element = scroller();
    let told = 0;
    const initialProps: { x: number | null } = { x: 400 };
    const view = renderHook(
      ({ x }: typeof initialProps) => {
        useEdgeScroll({ current: element }, x, () => {
          told += 1;
        });
      },
      { initialProps },
    );
    frame(0);
    frame(25);
    frame(50);
    expect(element.scrollLeft).toBe(48);
    expect(told).toBe(2);
    view.rerender({ x: null });
    expect(frames.size).toBe(0);
    frame(75);
    expect(element.scrollLeft).toBe(48);
  });

  test('pulls nothing whose content fits', () => {
    const element = scroller(400);
    renderHook(() => {
      useEdgeScroll({ current: element }, 400, () => {
        throw new Error('nothing to move');
      });
    });
    frame(0);
    frame(25);
    expect(element.scrollLeft).toBe(0);
  });

  test('stays where it is while the pointer is in the middle, and asks for no frame once gone', () => {
    const element = scroller();
    const view = renderHook(() => {
      useEdgeScroll({ current: element }, 200, () => {
        throw new Error('nothing moved');
      });
    });
    frame(0);
    frame(25);
    expect(element.scrollLeft).toBe(0);
    view.unmount();
    expect(frames.size).toBe(0);
  });
});
