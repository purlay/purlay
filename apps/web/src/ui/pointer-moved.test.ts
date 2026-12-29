import { beforeEach, describe, expect, onTestFinished, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { pointerMoved, trackPointer } from './pointer-moved';

installDom();

beforeEach(() => {
  onTestFinished(trackPointer(document));
});

const report = (type: string, x: number, y: number): boolean => {
  const event = new window.PointerEvent(type, { bubbles: true, clientX: x, clientY: y });
  document.body.dispatchEvent(event);
  return pointerMoved({ nativeEvent: event });
};

describe('pointerMoved', () => {
  test('is a move to somewhere else, not one reported again where the pointer stands', () => {
    expect(report('pointermove', 10, 10)).toBe(true);
    expect(report('pointermove', 10, 11)).toBe(true);
    // What scrolls under a resting pointer is reported at the same place.
    expect(report('pointermove', 10, 11)).toBe(false);
    expect(report('pointermove', 12, 11)).toBe(true);
  });

  test('knows where a press stood, so what opens under the pointer does not take it for a move', () => {
    report('pointerdown', 40, 50);
    expect(report('pointermove', 40, 50)).toBe(false);
  });
});
