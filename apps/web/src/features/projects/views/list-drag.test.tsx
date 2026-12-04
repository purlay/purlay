/**
 * Dragging a List row (addendum A4): offered only in Manual order, ungrouped and unfiltered, the Sort menu saying why otherwise; a
 * row carried past a few pixels lands after the sibling above the gap it is let go at, one change with one Undo; Escape puts it
 * back. The rows' boxes are laid out here as the window draws them: a row's height apart, by their place in the List.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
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

/** Presses a row's title and carries it to a height, as a mouse does. */
const carry = (world: World, title: string, toY: number): void => {
  const row = rowOf(world, title);
  const from = rowTop(world, title) + ROW / 2;
  const target = within(row).getByText(title);
  fireEvent.pointerDown(target, { button: 0, pointerType: 'mouse', clientX: 300, clientY: from });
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
    expect(rowOf(world, 'Kira sözleşmesi').style.opacity).toBe('0.35');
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
    expect(place.style.opacity).toBe('0.35');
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
    carry(world, 'Kira sözleşmesi', rowTop(world, 'Tadilat firması seçimi') + ROW + 4);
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
    await ready.view.findByRole('menu');
    expect(ready.view.queryByText(/to drag/i)).toBeNull();
    await leave(ready);
  });
});
