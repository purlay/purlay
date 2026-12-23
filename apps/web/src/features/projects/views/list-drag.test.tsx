/**
 * Dragging a List row (addendum A4): offered only in Manual order, ungrouped and unfiltered, the Sort menu saying why otherwise; a
 * row carried past a few pixels lands after the sibling above the gap it is let go at, one change with one Undo; Escape puts it
 * back. The rows' boxes are laid out here as the window draws them: a row's height apart, by their place in the List.
 */
import { cssVar } from '@purlay/tokens';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  clearToasts,
  id,
  leave,
  open,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

const ROW = 32;
const LIST_TOP = 200;
let restore = (): void => undefined;

beforeAll(() => {
  // Put back on the same prototype, which outlives the page's globals at the end of the file.
  const prototype = Element.prototype;
  const real = Object.getOwnPropertyDescriptor(prototype, 'getBoundingClientRect');
  restore = (): void => {
    if (real !== undefined) Object.defineProperty(prototype, 'getBoundingClientRect', real);
  };
  // A row's box from its place in the window; anything else is the List's box at the top.
  Element.prototype.getBoundingClientRect = function box(this: Element): DOMRect {
    const at = this.getAttribute('aria-rowindex');
    const top = at === null ? LIST_TOP : LIST_TOP + (Number(at) - 1) * ROW;
    return new DOMRect(0, top, 1000, at === null ? 600 : ROW);
  };
});

afterAll(() => {
  restore();
});

afterEach(async () => {
  await clearToasts();
  // A stage folded by one test is kept on the device: the next starts as a project never opened here.
  localStorage.clear();
});

const rowTop = (world: World, title: string): number =>
  LIST_TOP + (Number(rowOf(world, title).getAttribute('aria-rowindex')) - 1) * ROW;

/** The List's scroller: the nearest ancestor of a row that scrolls. */
const scrollerOf = (world: World): HTMLElement => {
  for (let at = rowOf(world, 'Kira sözleşmesi').parentElement; at !== null; at = at.parentElement)
    if (/(^|\s)overflow-auto(\s|$)/.test(at.className)) return at;
  throw new Error('no scroller');
};

/** A row's grip: the item's glyph, which a row is carried from alone (D-448). */
const gripOf = (world: World, title: string): Element => {
  const grip = rowOf(world, title).querySelector('[data-drag-handle]');
  if (grip === null) throw new Error(`no grip on ${title}`);
  return grip;
};

/** Presses a row's grip and carries it to a height, as a mouse does. */
const carry = (world: World, title: string, toY: number, from = gripOf(world, title)): void => {
  const at = rowTop(world, title) + ROW / 2;
  fireEvent.pointerDown(from, { button: 0, pointerType: 'mouse', clientX: 300, clientY: at });
  carryOn(at, toY);
};

const carryOn = (from: number, toY: number): void => {
  fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: from + 10 });
  fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: toY });
};

describe('dragging a List row (addendum A4)', () => {
  test('a row let go under its next sibling lands after it: one change, said with one Undo that puts it back', async () => {
    const world = await open();
    // Plan › Kira sözleşmesi, Tadilat firması seçimi (with Açılış daveti under it, folded or not).
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    carry(world, 'Kira sözleşmesi', below);
    await settle();
    // Its place is faint, and a line marks where it would land.
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe(cssVar('opacity-carried'));
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 300, clientY: below });
    await settle();
    expect(world.updated).toEqual([{ itemId: id(3), request: { after: id(4) } }]);
    const said = await world.view.findByText('Moved IZM-3');
    await person().click(
      within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
        name: 'Undo',
      }),
    );
    await waitFor(() => {
      expect(world.updated.at(-1)).toEqual({ itemId: id(3), request: { after: null } });
    });
    await leave(world);
  });

  test('a row picked up and let go before anything is drawn lands under the pointer, and nothing stays lifted (#1952)', async () => {
    const world = await open();
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    const at = rowTop(world, 'Kira sözleşmesi') + ROW / 2;
    const press = { button: 0, pointerType: 'mouse', clientX: 300, clientY: at };
    fireEvent.pointerDown(gripOf(world, 'Kira sözleşmesi'), press);
    act(() => {
      for (const type of ['pointermove', 'pointerup'])
        window.dispatchEvent(new MouseEvent(type, { clientX: 300, clientY: below }));
    });
    await settle();
    expect(world.updated).toEqual([{ itemId: id(3), request: { after: id(4) } }]);
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe('');
    await leave(world);
  });

  test('a row let go past its last move lands where it was let go; a finger carries none (#1952)', async () => {
    const world = await open();
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    const at = rowTop(world, 'Kira sözleşmesi') + ROW / 2;
    for (const pointerType of ['touch', 'mouse']) {
      const press = { button: 0, pointerType, clientX: 300, clientY: at };
      fireEvent.pointerDown(gripOf(world, 'Kira sözleşmesi'), press);
      // Picked up a little above its place: a release here would leave it where it was.
      fireEvent.pointerMove(window, { pointerType, clientX: 300, clientY: at - 20 });
      await settle();
      expect(world.updated).toEqual([]);
      fireEvent.pointerUp(window, { pointerType, clientX: 300, clientY: below });
      await settle();
    }
    expect(world.updated).toEqual([{ itemId: id(3), request: { after: id(4) } }]);
    await leave(world);
  });

  test('a row is carried from its grip alone: pressed on its title or a cell, it stays, and the press is a click', async () => {
    const world = await open();
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    const row = rowOf(world, 'Kira sözleşmesi');
    carry(world, 'Kira sözleşmesi', below, within(row).getByText('Kira sözleşmesi'));
    await settle();
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe('');
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 300, clientY: below });
    await settle();
    expect(world.updated).toEqual([]);
    // The grip says what it is under the pointer; the row's own cursor is the plain one.
    expect(gripOf(world, 'Kira sözleşmesi').className).toContain('cursor-grab');
    expect(row.className).not.toContain('cursor-grab');
    await leave(world);
  });

  test('while it is carried the rows part: its place stands in the gap, inert, and the sibling it passed takes its row', async () => {
    const world = await open();
    const top = (title: string): number =>
      Number(/translateY\((-?[\d.]+)px\)/.exec(rowOf(world, title).style.transform)?.[1]);
    const kiraWas = top('Kira sözleşmesi');
    carry(world, 'Kira sözleşmesi', rowTop(world, 'Tadilat firması seçimi') + ROW + 4);
    await settle();
    const place = rowOf(world, 'Kira sözleşmesi');
    expect(place.getAttribute('aria-hidden')).toBe('true');
    expect(place.hasAttribute('inert')).toBe(true);
    expect(place.getAttribute('aria-rowindex')).toBeNull();
    expect(place.style.opacity).toBe(cssVar('opacity-carried'));
    expect(top('Tadilat firması seçimi')).toBe(kiraWas);
    expect(top('Kira sözleşmesi')).toBeGreaterThan(kiraWas);
    // Escape: the rows go back, the row is a row again.
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { pointerType: 'mouse' });
    await settle();
    expect(top('Kira sözleşmesi')).toBe(kiraWas);
    expect(rowOf(world, 'Kira sözleşmesi').getAttribute('aria-hidden')).toBeNull();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('after a drop the next click is a click again: a stage heading’s toggle still folds it', async () => {
    const world = await open();
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    carry(world, 'Kira sözleşmesi', below);
    await settle();
    // The release lands on the List, the rows ignoring the pointer while carrying: its click is not a row's.
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 300, clientY: below });
    fireEvent.click(world.main());
    await new Promise((resolve) => setTimeout(resolve, 5));
    await settle();
    const toggle = within(stageOf(world, 'Plan')).getByRole('button', { expanded: true });
    await person().click(toggle);
    await settle();
    expect(within(stageOf(world, 'Plan')).getByRole('button', { expanded: false })).toBeDefined();
    await leave(world);
  });

  test('Escape puts it back, and the release asks for nothing', async () => {
    const world = await open();
    const below = rowTop(world, 'Tadilat firması seçimi') + ROW + 4;
    carry(world, 'Kira sözleşmesi', below);
    await settle();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 300, clientY: below });
    // The release's click, on the row it is over, is still the drag's: it opens nothing.
    fireEvent.click(within(rowOf(world, 'Kira sözleşmesi')).getByText('Kira sözleşmesi'));
    await settle();
    expect(world.updated).toEqual([]);
    expect(world.here()).not.toContain('item=');
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe('');
    await leave(world);
  });

  test('under another sort nothing is carried, and the Sort menu says to sort by Manual order', async () => {
    const world = await open({ path: '?sort=due' });
    // No grip is drawn where nothing is carried: the item's glyph is a glyph.
    expect(rowOf(world, 'Kira sözleşmesi').querySelector('[data-drag-handle]')).toBeNull();
    const row = rowOf(world, 'Kira sözleşmesi');
    carry(
      world,
      'Kira sözleşmesi',
      rowTop(world, 'Tadilat firması seçimi') + ROW + 4,
      within(row).getByText('Kira sözleşmesi'),
    );
    fireEvent.pointerUp(window, { pointerType: 'mouse' });
    await settle();
    expect(world.updated).toEqual([]);
    await person().click(within(world.main()).getByRole('button', { name: /^Sort/ }));
    expect(await world.view.findByText('Sort by Manual order to drag')).toBeDefined();
    await leave(world);
  });

  test('grouped or narrowed, the Sort menu says to remove grouping and filters', async () => {
    const world = await open({ path: '?done=hide' });
    await person().click(within(world.main()).getByRole('button', { name: /^Sort/ }));
    expect(await world.view.findByText('To drag, remove grouping and filters')).toBeDefined();
    await leave(world);
    const ready = await open();
    await person().click(within(ready.main()).getByRole('button', { name: /^Sort/ }));
    // The List's Sort is a menu of its own (D-432, the approved F6 prototype).
    await ready.view.findByRole('menu', { name: /^Sort/ });
    expect(ready.view.queryByText(/to drag/i)).toBeNull();
    await leave(ready);
  });

  test('a press cancelled by the system puts the row back and asks for nothing', async () => {
    const world = await open();
    carry(world, 'Kira sözleşmesi', rowTop(world, 'Tadilat firması seçimi') + ROW + 4);
    await settle();
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe(cssVar('opacity-carried'));
    fireEvent.pointerCancel(window, { pointerType: 'mouse' });
    await settle();
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe('');
    expect(rowOf(world, 'Kira sözleşmesi').getAttribute('aria-hidden')).toBeNull();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a row carried to the List’s lower edge scrolls it down, and to its upper edge back up, until it is let go', async () => {
    const world = await open();
    const scroller = scrollerOf(world);
    const from = rowTop(world, 'Kira sözleşmesi') + ROW / 2;
    fireEvent.pointerDown(gripOf(world, 'Kira sözleşmesi'), {
      button: 0,
      pointerType: 'mouse',
      clientX: 300,
      clientY: from,
    });
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: from + 10 });
    // The List's box is 600 tall from LIST_TOP: its last pixels are the lower edge.
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: LIST_TOP + 598 });
    await waitFor(() => {
      expect(scroller.scrollTop).toBeGreaterThan(20);
    });
    const down = scroller.scrollTop;
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: LIST_TOP + 2 });
    await waitFor(() => {
      expect(scroller.scrollTop).toBeLessThan(down);
    });
    // Let go in the middle: nothing scrolls on.
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 300, clientY: LIST_TOP + 300 });
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 300, clientY: LIST_TOP + 300 });
    await settle();
    const rested = scroller.scrollTop;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(scroller.scrollTop).toBe(rested);
    await leave(world);
  });

  test('the wheel under a carried row moves its place to what is now under the copy', async () => {
    const world = await open();
    const scroller = scrollerOf(world);
    carry(world, 'Kira sözleşmesi', LIST_TOP + 2 * ROW);
    // The frame the move asked for has run (the pointer is off the edges): the wheel is the only mover now.
    await new Promise((resolve) => setTimeout(resolve, 60));
    const top = (): number =>
      Number(
        /translateY\((-?[\d.]+)px\)/.exec(rowOf(world, 'Kira sözleşmesi').style.transform)?.[1],
      );
    const was = top();
    scroller.scrollTop += 3 * ROW;
    fireEvent.scroll(scroller);
    await settle();
    expect(top()).not.toBe(was);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { pointerType: 'mouse' });
    await leave(world);
  });
});
