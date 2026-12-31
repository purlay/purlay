/** Where a carried card is held on a Board cut across (D-542), as its bands are told: by the pointer, by the keys, or nowhere. */
import { describe, expect, test } from 'bun:test';
import { heldOver } from './held-over';
import type { KeyCarry } from './use-band-carry';
import type { BoardDrag } from './use-board-drag';
import type { Crossing } from './use-crossing';

const FREE: Crossing = { lane: null, band: null, refusal: null };
const REFUSED: Crossing = { ...FREE, refusal: { reason: 'why', said: 'Can’t go: why' } };
const DRAG: BoardDrag = {
  itemId: 'a',
  from: 'todo',
  over: 'doing',
  band: 'ayse',
  at: 2,
  x: 0,
  y: 0,
  fromX: 0,
  fromY: 0,
  dx: 0,
  dy: 0,
  width: 220,
  height: 80,
  carried: null,
};
const CARRY: KeyCarry = { itemId: 'a', laneId: 'done', fold: 'nobody', height: 60, together: null };

describe('where a card is held', () => {
  test('by the pointer is the place under it, by the keys the first one there, with why it is refused', () => {
    expect(heldOver(DRAG, null, FREE)).toEqual({
      laneId: 'doing',
      fold: 'ayse',
      at: 2,
      height: 80,
      refusal: null,
      byKeys: false,
    });
    expect(heldOver(null, CARRY, REFUSED)).toEqual({
      laneId: 'done',
      fold: 'nobody',
      at: 0,
      height: 60,
      refusal: 'Can’t go: why',
      byKeys: true,
    });
  });

  test('is nowhere over its own place, off the Board, and while nothing is carried', () => {
    expect(heldOver(DRAG, null, null)).toBeNull();
    expect(heldOver({ ...DRAG, over: null, band: null }, null, FREE)).toBeNull();
    expect(heldOver(null, null, FREE)).toBeNull();
  });
});
