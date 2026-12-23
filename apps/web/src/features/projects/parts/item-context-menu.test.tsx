/**
 * An item's context menu (D-417) on a project's List and Board: a right click opens the item's one menu at the pointer, Shift+F10
 * and the menu key under the focused row or card; Copy ID copies the key; Escape gives the focus back to the item; a row among
 * several chosen acts on them all; the browser keeps its own menu on a field, under a finger and inside what the menu opened.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  clearToasts,
  ITEMS,
  id,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { isMenuKey } from '../../../ui/menu';

installDom();
tallViewports();

let copied: string[] = [];

/** A clipboard that records: put back after a person's click, as the user-event library puts in its own. */
const recordCopies = (): void => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string): Promise<void> => {
        copied.push(text);
        return Promise.resolve();
      },
    },
  });
};

beforeEach(() => {
  copied = [];
  recordCopies();
});

afterEach(async () => {
  await clearToasts();
});

const KIRA = 'Kira sözleşmesi';
const RAF = 'Raf montajı';
const TADILAT = 'Tadilat firması seçimi';

/** The open menu's entries, by their words alone (a key at an entry's end is not its name). */
const entries = (menu: HTMLElement): string[] =>
  [...menu.querySelectorAll('[role^="menuitem"]')].map((entry) => {
    const words = entry.getAttribute('aria-labelledby');
    const named = words === null ? null : document.getElementById(words);
    return (named ?? entry).textContent.trim();
  });

/** The box the open context menu opens from, on the page's body. */
const anchor = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-context-anchor]');
  if (found === null) throw new Error('no context menu');
  return found;
};

const rightClick = (target: Element, x = 120, y = 80): boolean =>
  fireEvent.contextMenu(target, { clientX: x, clientY: y, button: 2 });

const menuOf = (world: World, name: RegExp | string): Promise<HTMLElement> =>
  world.view.findByRole('menu', { name });

describe('the keys that open a context menu', () => {
  test('are the menu key and Shift+F10, and F10 alone is not', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true);
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true);
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false);
    expect(isMenuKey({ key: 'Enter', shiftKey: true })).toBe(false);
  });
});

describe('a List row’s context menu', () => {
  test('a right click opens the item’s menu at the pointer, the same entries as its ⋯, and Copy ID copies its key', async () => {
    const world = await open();
    expect(rightClick(rowOf(world, RAF), 140, 90)).toBe(false);
    const menu = await menuOf(world, 'More for IZM-6');
    expect(entries(menu)).toEqual([
      'Open',
      'Assign to me',
      'Change due date',
      'Copy ID',
      'Copy link',
      'Add sub-item',
      'Move to stage…',
      'Move up',
      'Move down',
      'Delete',
    ]);
    // The row it is for stays marked while the menu is open.
    expect(rowOf(world, RAF).hasAttribute('data-menu-for')).toBe(true);
    expect(rowOf(world, KIRA).hasAttribute('data-menu-for')).toBe(false);
    expect(anchor().style.left).toBe('140px');
    expect(anchor().style.top).toBe('90px');
    // A press, not a person's click: the user-event library puts its own clipboard in the page.
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy ID' }));
    await settle();
    expect(copied).toEqual(['IZM-6']);
    expect(world.view.getAllByText('Copied IZM-6').length).toBeGreaterThan(0);

    rightClick(rowOf(world, RAF));
    fireEvent.click(
      within(await menuOf(world, 'More for IZM-6')).getByRole('menuitem', { name: 'Copy link' }),
    );
    await settle();
    expect(copied.at(-1)).toContain(`item=${id(6)}`);

    rightClick(rowOf(world, RAF));
    await person().click(
      within(await menuOf(world, 'More for IZM-6')).getByRole('menuitem', { name: 'Delete' }),
    );
    expect((await world.view.findByRole('dialog')).textContent).toContain('Delete');
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('Escape closes it and gives the focus back to the row; an entry acts on the item', async () => {
    const world = await open();
    rightClick(rowOf(world, RAF));
    await menuOf(world, 'More for IZM-6');
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(rowOf(world, RAF));
    expect(rowOf(world, RAF).hasAttribute('data-menu-for')).toBe(false);

    // The page scrolled under it closes it; its own list scrolling does not, nor a scroll that leaves the row where it was (#1852).
    rightClick(rowOf(world, RAF));
    const scrolled = await menuOf(world, 'More for IZM-6');
    fireEvent.scroll(scrolled);
    fireEvent.scroll(world.main());
    await settle();
    expect(world.view.queryByRole('menu')).not.toBeNull();
    // This page lays nothing out, so the row says where the scroll left it.
    const row = rowOf(world, RAF);
    const box = row.getBoundingClientRect();
    row.getBoundingClientRect = (): DOMRect =>
      new DOMRect(box.x, box.y - 40, box.width, box.height);
    fireEvent.scroll(world.main());
    await settle();
    expect(world.view.queryByRole('menu')).toBeNull();

    rightClick(rowOf(world, RAF));
    const menu = await menuOf(world, 'More for IZM-6');
    await person().click(within(menu).getByRole('menuitem', { name: 'Assign to me' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { assigneeId: IDS.me } });
    // The toast's Undo, pressed once the menu has gone, reads the project as it is now: it gives the item back.
    const undo = (await world.view.findAllByRole('button', { name: 'Undo' })).at(-1);
    if (undo === undefined) throw new Error('no Undo');
    await person().click(undo);
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { assigneeId: null } });
    await leave(world);
  });

  test('Move down and Move up step the row among its siblings', async () => {
    const world = await open({
      items: ITEMS.map((each) => ({ ...each, rank: String.fromCharCode(64 + each.number) })),
    });
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: /^Move down/ }),
    );
    await settle();
    expect(world.updated.at(-1)).toEqual({ itemId: id(3), request: { after: id(4) } });

    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: /^Move up/ }),
    );
    await settle();
    expect(world.updated.at(-1)).toEqual({ itemId: id(3), request: { after: null } });
    await leave(world);
  });

  test('Shift+F10 and the menu key open it under the focused row, even where the row’s ⋯ is not drawn', async () => {
    const world = await open();
    rowOf(world, KIRA).focus();
    await person().keyboard('{Shift>}{F10}{/Shift}');
    const menu = await menuOf(world, 'More for IZM-3');
    expect(entries(menu)).toContain('Copy ID');
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(rowOf(world, KIRA));
    await person().keyboard('{ContextMenu}');
    expect(await menuOf(world, 'More for IZM-3')).toBeTruthy();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('Move to stage… opens the places beside where the menu was, and the focus comes back to the row', async () => {
    const world = await open();
    rightClick(rowOf(world, RAF));
    const menu = await menuOf(world, 'More for IZM-6');
    await person().click(within(menu).getByRole('menuitem', { name: 'Move to stage…' }));
    const places = await world.view.findByRole('listbox', { name: 'Move to stage…' });
    await person().click(within(places).getByRole('option', { name: /Plan/ }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(1) } });

    rightClick(rowOf(world, RAF));
    await person().click(
      within(await menuOf(world, 'More for IZM-6')).getByRole('menuitem', {
        name: 'Move to stage…',
      }),
    );
    await world.view.findByRole('listbox', { name: 'Move to stage…' });
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(rowOf(world, RAF));
    await leave(world);
  });

  test('a guest is offered Open, Copy ID and Copy link alone', async () => {
    const world = await open({ guest: true });
    rightClick(rowOf(world, RAF));
    expect(entries(await menuOf(world, 'More for IZM-6'))).toEqual([
      'Open',
      'Copy ID',
      'Copy link',
    ]);
    await leave(world);
  });

  test('a row among several chosen acts on them all; a row not chosen, on itself', async () => {
    const world = await open();
    await person().click(within(rowOf(world, RAF)).getByRole('checkbox'));
    await person().click(within(rowOf(world, TADILAT)).getByRole('checkbox'));
    recordCopies();
    rightClick(rowOf(world, RAF));
    const menu = await menuOf(world, 'Actions for 2 items');
    expect(within(menu).getByText('2 selected')).toBeTruthy();
    expect(entries(menu)).toEqual(['Assign to me', 'Copy IDs', 'Copy links', 'Delete']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy IDs' }));
    await settle();
    expect(copied).toEqual(['IZM-4\nIZM-6']);
    expect(world.view.getAllByText('Copied 2 IDs').length).toBeGreaterThan(0);

    rightClick(rowOf(world, RAF));
    fireEvent.click(
      within(await menuOf(world, 'Actions for 2 items')).getByRole('menuitem', {
        name: 'Copy links',
      }),
    );
    await settle();
    expect(copied.at(-1)?.split('\n')).toHaveLength(2);
    expect(copied.at(-1)).toContain(`item=${id(4)}`);

    // Tadilat is the viewer's already: only Raf is given, and said as one.
    rightClick(rowOf(world, RAF));
    await person().click(
      within(await menuOf(world, 'Actions for 2 items')).getByRole('menuitem', {
        name: 'Assign to me',
      }),
    );
    await settle();
    expect(world.updated.map((each) => [each.itemId, each.request.assigneeId])).toEqual([
      [id(6), IDS.me],
    ]);
    expect((await world.view.findAllByText('Assigned 1 item to you')).length).toBeGreaterThan(0);

    rightClick(rowOf(world, RAF));
    await person().click(
      within(await menuOf(world, 'Actions for 2 items')).getByRole('menuitem', { name: 'Delete' }),
    );
    expect((await world.view.findByRole('dialog')).textContent).toContain('Delete 2 items?');
    await person().keyboard('{Escape}');
    await settle();

    rightClick(rowOf(world, KIRA));
    expect(await menuOf(world, 'More for IZM-3')).toBeTruthy();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('a field, a finger and a right click inside the open menu keep the browser’s own menu', async () => {
    const world = await open();
    const row = rowOf(world, RAF);
    // A finger's long press is the List's hold on a phone (D-415), never this menu.
    fireEvent.pointerDown(row, { pointerType: 'touch', button: 0 });
    expect(rightClick(row)).toBe(true);
    expect(world.view.queryByRole('menu')).toBeNull();
    fireEvent.pointerUp(row, { pointerType: 'touch' });

    fireEvent.pointerDown(row, { pointerType: 'mouse', button: 2 });
    rightClick(row);
    const menu = await menuOf(world, 'More for IZM-6');
    // Drawn on the page's body, yet React hands its right click to the row: it is not the row's.
    expect(rightClick(within(menu).getByRole('menuitem', { name: 'Copy ID' }))).toBe(true);
    await person().keyboard('{Escape}');
    await settle();

    const field = document.createElement('input');
    row.append(field);
    expect(rightClick(field)).toBe(true);
    field.remove();
    await leave(world);
  });

  test('a keyboard’s right click, with no point of its own, opens it under the row', async () => {
    const world = await open();
    expect(fireEvent.contextMenu(rowOf(world, RAF), { clientX: 0, clientY: 0 })).toBe(false);
    expect(await menuOf(world, 'More for IZM-6')).toBeTruthy();
    // jsdom lays nothing out: the row's box is at 0, 0 with no size, which is where the menu opens from.
    expect(anchor().style.left).toBe('0px');
    await person().keyboard('{Escape}');
    await leave(world);
  });
});

describe('a Board card’s context menu', () => {
  test('a right click opens the card’s menu with its statuses, and a status chosen moves it', async () => {
    const world = await open({ path: '?view=board' });
    const card = world.view.getByRole('listitem', { name: /Raf montajı/ });
    expect(rightClick(card)).toBe(false);
    const menu = await menuOf(world, 'More for IZM-6');
    expect(entries(menu)).toContain('Copy ID');
    expect(entries(menu)).toContain('In progress');
    expect(card.hasAttribute('data-menu-for')).toBe(true);
    await person().click(within(menu).getByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(world.updated.at(-1)?.itemId).toBe(id(6));
    await leave(world);
  });

  test('Shift+F10 opens it under the focused card, and Escape gives the focus back to the card', async () => {
    const world = await open({ path: '?view=board' });
    const card = world.view.getByRole('listitem', { name: /Raf montajı/ });
    card.focus();
    await person().keyboard('{Shift>}{F10}{/Shift}');
    expect(await menuOf(world, 'More for IZM-6')).toBeTruthy();
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(world.view.getByRole('listitem', { name: /Raf montajı/ }));
    await leave(world);
  });

  test('a card’s title being changed keeps the browser’s menu on its field', async () => {
    const world = await open({ path: '?view=board' });
    const card = world.view.getByRole('listitem', { name: /Raf montajı/ });
    card.focus();
    await person().keyboard('{F2}');
    const field = await within(card).findByRole('textbox');
    expect(rightClick(field)).toBe(true);
    expect(world.view.queryByRole('menu')).toBeNull();
    await person().keyboard('{Escape}');
    await leave(world);
  });
});
