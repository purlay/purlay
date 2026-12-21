/**
 * What the List's rows and the Board's cards share (`row-parts.tsx`): the assignee of an item whose person left, and what a
 * finish refused over an open blocker offers on its card and in its toast (G2 design §3.1, §3.4).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { person } from '../../../testing/user';
import { installDom } from '../../../testing/dom';
import {
  ITEMS,
  blockedRefusal,
  blocksLink,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { textLinePixels, underCell } from './row-parts';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const RAF = id(6);
const TADILAT = id(4);
const blocker = {
  id: TADILAT,
  key: 'IZM-4',
  title: 'Tadilat firması seçimi',
  projectId: null,
  archived: false,
};

const cardOf = (world: World, key: string): HTMLElement =>
  world.view.getByRole('listitem', { name: new RegExp(`^${key} `) });

/** Raf montajı (IZM-6) asked onto Done from its card, with the key that number stands for. */
const finishRafOnBoard = async (world: World): Promise<void> => {
  await settle();
  act(() => {
    cardOf(world, 'IZM-6').focus();
  });
  await person().keyboard('3');
  await settle();
};

describe('the assignee of a row', () => {
  test('a person no longer on the project is read as a former member, not as a blank', async () => {
    const world = await open({
      items: ITEMS.map((each) =>
        each.id === RAF ? item(6, { ...each, assigneeId: id(997) }) : each,
      ),
    });
    // At a desk the row draws the assignee in its own column (a phone's line under the title is a phone's alone).
    expect(within(rowOf(world, 'Raf montajı')).getAllByText('A former member').length).toBe(1);
    await leave(world);
  });
});

describe('a finish refused on the Board', () => {
  test('its card offers to open the first blocker and to close the line; the toast offers the same blocker', async () => {
    const world = await open({
      path: '?view=board',
      role: 'member',
      links: [blocksLink(1, TADILAT, RAF)],
      over: { updateWorkItem: () => Promise.reject(blockedRefusal([blocker], 1, false)) },
    });
    await finishRafOnBoard(world);
    const card = cardOf(world, 'IZM-6');
    const line = within(card).getByRole('button', { name: 'Open IZM-4' });
    expect(line).toBeDefined();
    // The toast says it once, with the same way in to the blocker.
    const inToast = world.view
      .getAllByRole('button', { name: 'Open IZM-4' })
      .filter((button) => !card.contains(button));
    expect(inToast).toHaveLength(1);
    // The card's line has a close of its own, where the List's row has none: closing it takes the line away.
    await person().click(within(card).getByRole('button', { name: 'Close' }));
    await settle();
    expect(within(cardOf(world, 'IZM-6')).queryByRole('button', { name: 'Open IZM-4' })).toBeNull();
    await person().click(must(inToast[0]));
    await waitFor(() => {
      expect(world.here()).toContain(`item=${TADILAT}`);
    });
    await leave(world);
  });

  test('for the lead the toast offers Finish anyway…, which opens its question', async () => {
    const world = await open({
      path: '?view=board',
      links: [blocksLink(1, TADILAT, RAF)],
      over: { updateWorkItem: () => Promise.reject(blockedRefusal([blocker], 1, true)) },
    });
    await finishRafOnBoard(world);
    const card = cardOf(world, 'IZM-6');
    const inToast = world.view
      .getAllByRole('button', { name: 'Finish anyway…' })
      .filter((button) => !card.contains(button));
    expect(inToast).toHaveLength(1);
    await person().click(must(inToast[0]));
    expect(await world.view.findByRole('dialog', { name: /anyway\?$/ })).toBeDefined();
    await leave(world);
  });
});

describe('a text style’s line in pixels, which a window’s arithmetic reads (D-387 step 7)', () => {
  // Read in each test: the document is installed for the tests, not while they are collected.
  const root = (): CSSStyleDeclaration => document.documentElement.style;
  afterEach(() => {
    root().removeProperty('--text-note-size');
    root().removeProperty('--text-note-leading');
  });

  test('is its size times its ratio, to the whole pixel the ratio is written for', () => {
    root().setProperty('--text-note-size', '13px');
    root().setProperty('--text-note-leading', '1.5385');
    expect(textLinePixels('note')).toBe(20);
  });

  test('is the windows’ 32 when no stylesheet is loaded, as every other length they read', () => {
    expect(textLinePixels('note')).toBe(32);
  });
});

describe('where a List cell’s pill opens its menu (D-458, #2025)', () => {
  test('under the whole cell by the menus’ 4px, its edge on the cell’s, never over the cell’s ring', () => {
    // A 24px pill in the middle of a 48px row, 8px in from the cell's edge.
    const pill = { bottom: 136, left: 708 };
    const cell = { bottom: 148, left: 700 };
    const offsets = underCell(pill, cell);
    expect(offsets).toEqual({ side: 16, align: -8 });
    expect(pill.bottom + offsets.side).toBe(cell.bottom + 4);
    expect(pill.left + offsets.align).toBe(cell.left);
  });
});
