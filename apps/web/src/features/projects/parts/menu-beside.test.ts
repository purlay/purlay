/** Where a menu too long for the room above and below what it opens from goes (D-529). */
import { describe, expect, test } from 'bun:test';
import { MENU_GAP_PX, menuBeside } from './menu-beside';

const VIEW = { width: 1440, height: 900 };
const LONG = { width: 210, height: 570 };

/** A box of `width` by `height` at `left`, `top`; a point without them. */
const at = (
  left: number,
  top: number,
  width = 0,
  height = 0,
): { left: number; top: number; right: number; bottom: number } => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('a menu beside what it opens from', () => {
  test('one that fits below, or above, stays there', () => {
    expect(menuBeside(at(669, 200), LONG, VIEW, 'start')).toBeNull();
    expect(menuBeside(at(669, 700), LONG, VIEW, 'start')).toBeNull();
  });

  test('its gap and the window’s edge are counted: a pixel too long goes beside', () => {
    // Below 442: 900 - 442 - 4 (the gap) - 8 (the edge) = 446; above it less.
    expect(menuBeside(at(669, 442), { width: 210, height: 446 }, VIEW, 'start')).toBeNull();
    expect(menuBeside(at(669, 442), { width: 210, height: 447 }, VIEW, 'start')).not.toBeNull();
  });

  test('at the pointer it goes to the right, and to the left where the window ends', () => {
    expect(menuBeside(at(669, 442), LONG, VIEW, 'start')).toEqual({
      side: 'right',
      sideOffset: MENU_GAP_PX,
    });
    expect(menuBeside(at(1400, 442), LONG, VIEW, 'start')).toEqual({
      side: 'left',
      sideOffset: MENU_GAP_PX,
    });
  });

  test('a button whose menu ends with it has it to the left, else to the right, and never over itself', () => {
    expect(menuBeside(at(771, 427, 28, 28), LONG, VIEW, 'end')?.side).toBe('left');
    expect(menuBeside(at(100, 427, 28, 28), LONG, VIEW, 'end')?.side).toBe('right');
    // A phone's width with the button in its middle: no room on either side, so above or below as it was.
    const phone = { width: 390, height: 844 };
    expect(menuBeside(at(181, 400, 28, 28), LONG, phone, 'end')).toBeNull();
  });

  test('a List’s row has it over its start, not over the sidebar before it; a card has it after itself', () => {
    expect(menuBeside(at(369, 421, 1038, 41), LONG, VIEW, 'start')).toEqual({
      side: 'right',
      sideOffset: -1038,
    });
    expect(menuBeside(at(400, 380, 260, 120), LONG, VIEW, 'start')).toEqual({
      side: 'right',
      sideOffset: MENU_GAP_PX,
    });
  });
});
