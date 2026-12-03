import { describe, expect, test } from 'bun:test';
import { overshoot } from './reveal';

describe('how far a scroller moves to show a focused control whole', () => {
  const edge = { left: 100, right: 500 };

  test('not at all when the control and its ring lie inside', () => {
    expect(overshoot(edge, { left: 104, right: 496 }, 4)).toBe(0);
  });

  test('forward by what the ring passes the right edge, back by what it passes the left one', () => {
    expect(overshoot(edge, { left: 450, right: 520 }, 4)).toBe(24);
    expect(overshoot(edge, { left: 60, right: 140 }, 4)).toBe(-44);
  });

  test('a control wholly past the edge is brought in too', () => {
    expect(overshoot(edge, { left: 600, right: 690 }, 2)).toBe(192);
  });
});
