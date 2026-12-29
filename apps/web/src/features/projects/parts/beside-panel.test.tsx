/** The room the open item panel leaves the bar for chosen rows, and the mouse the bar does not come under (#2748). */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { lengthPx } from '@purlay/tokens';
import { installDom } from '../../../testing/dom';
import { roomBesidePanel, useRestingMouse } from './beside-panel';

installDom();

const PANEL = lengthPx['size-item-panel'];

const pageWidth = (width: number): void => {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  });
};

afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'clientWidth');
});

/** A list from `left`, `width` wide. */
const list = (left: number, width: number): Element => {
  const element = document.createElement('div');
  Object.defineProperty(element, 'clientWidth', { value: width });
  element.getBoundingClientRect = (): DOMRect =>
    DOMRect.fromRect({ x: left, y: 0, width, height: 400 });
  return element;
};

describe('the room beside the panel', () => {
  test('is the list up to the panel', () => {
    pageWidth(PANEL + 800);
    expect(roomBesidePanel(list(300, 1000))).toBe(500);
  });

  test('is the whole list where the panel does not reach it, and nothing where it covers it', () => {
    pageWidth(PANEL + 800);
    expect(roomBesidePanel(list(300, 400))).toBe(400);
    pageWidth(PANEL + 200);
    expect(roomBesidePanel(list(300, 1000))).toBe(0);
  });
});

describe('the resting mouse', () => {
  const BOX = DOMRect.fromRect({ x: 100, y: 100, width: 200, height: 40 });

  const mount = (): { readonly isIn: () => boolean; readonly moved: () => number } => {
    let moved = 0;
    let isIn: (box: DOMRect) => boolean = () => false;
    const Probe = (): null => {
      ({ isIn } = useRestingMouse(() => {
        moved += 1;
      }));
      return null;
    };
    render(<Probe />);
    return { isIn: () => isIn(BOX), moved: () => moved };
  };

  const at = (clientX: number, clientY: number, pointerType = 'mouse'): object => ({
    clientX,
    clientY,
    pointerType,
  });

  test('is known from its last move, and told once as it goes on from where it was asked for', () => {
    const { isIn, moved } = mount();
    expect(isIn()).toBe(false);
    fireEvent.pointerMove(document.body, at(150, 120));
    expect(isIn()).toBe(true);
    // The page under it changed, the mouse did not move.
    fireEvent.pointerMove(document.body, at(150, 120));
    expect(moved()).toBe(0);
    fireEvent.pointerMove(document.body, at(150, 121));
    fireEvent.pointerMove(document.body, at(150, 122));
    expect(moved()).toBe(1);
  });

  test('is told of nothing where it was outside the box', () => {
    const { isIn, moved } = mount();
    fireEvent.pointerMove(document.body, at(99, 120));
    expect(isIn()).toBe(false);
    fireEvent.pointerMove(document.body, at(98, 120));
    expect(moved()).toBe(0);
  });

  test('is no matter to a finger, nor once the keys are used', () => {
    const { isIn, moved } = mount();
    fireEvent.pointerDown(document.body, at(150, 120, 'touch'));
    expect(isIn()).toBe(false);
    fireEvent.pointerDown(document.body, at(150, 120));
    expect(isIn()).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(moved()).toBe(1);
    expect(isIn()).toBe(false);
  });
});
