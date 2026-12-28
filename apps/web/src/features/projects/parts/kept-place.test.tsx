/**
 * The keyboard's place when the item it waits on leaves the view (#1812, D-417): an item deleted by someone else while its menu,
 * a picker that menu opened, or the bar's menu for it is open. The menu goes, the focus goes to the nearest item still drawn —
 * the next, else the one before, in its own column first — or else to the page's heading, never to the page, and a screen
 * reader hears that the item was removed. What the person does themselves is not said as removed.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  clearToasts,
  DONE,
  ITEMS,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';
import { nearestLeft } from './kept-place';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  // A stage or a branch folded here is remembered: the next test starts from the List as it first opens.
  for (const key of Object.keys(localStorage))
    if (key.startsWith('purlay.projects.expanded.')) localStorage.removeItem(key);
});

const KIRA = 'Kira sözleşmesi';
const TADILAT = 'Tadilat firması seçimi';
const RAF = 'Raf montajı';

const REMOVED = 'That item was removed';

/** The items without these and what is under them, as the server holds them once someone else deleted them. */
const without =
  (...gone: readonly string[]) =>
  (items: readonly SnapshotItem[]): readonly SnapshotItem[] => {
    const out = new Set(gone);
    let grew = true;
    while (grew) {
      grew = false;
      for (const each of items)
        if (each.parentId !== null && out.has(each.parentId) && !out.has(each.id)) {
          out.add(each.id);
          grew = true;
        }
    }
    return items.filter((each) => !out.has(each.id));
  };

/** What the screen's polite lines say now. */
const spoken = (): string =>
  [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
    .map((line) => line.textContent)
    .join(' | ');

const rightClick = (target: Element): void => {
  fireEvent.contextMenu(target, { clientX: 120, clientY: 80, button: 2 });
};

/** Whether a row or a card of this title is drawn in the view (not a toast that names it). */
const drawnRow = (world: World, title: string): boolean =>
  [...world.main().querySelectorAll('[data-item-row], [data-item-id]')].some((row) =>
    row.textContent.includes(title),
  );

const menuOf = (world: World, name: RegExp | string): Promise<HTMLElement> =>
  world.view.findByRole('menu', { name });

describe('the nearest item left', () => {
  test('is the next one still drawn, else the one before, in its own column first, else none', () => {
    const now = (...ids: string[]): ReadonlySet<string> => new Set(ids);
    expect(nearestLeft([['a', 'b', 'c']], now('a', 'c'), 'b')).toBe('c');
    expect(nearestLeft([['a', 'b', 'c']], now('a'), 'b')).toBe('a');
    expect(nearestLeft([['a', 'b', 'c', 'd']], now('a', 'd'), 'b')).toBe('d');
    // A column's own cards come first: the one above in its column before the next column's first.
    expect(nearestLeft([['a', 'b'], ['c']], now('a', 'c'), 'b')).toBe('a');
    // A column left empty: the nearest in the board's reading order.
    expect(nearestLeft([['a'], ['b'], ['c']], now('a', 'c'), 'b')).toBe('c');
    expect(nearestLeft([['a', 'b']], now(), 'a')).toBeNull();
    // One never drawn has no place to keep.
    expect(nearestLeft([['a', 'b']], now('a', 'b'), 'x')).toBeNull();
  });
});

describe('a List row’s menu whose item someone else deletes', () => {
  test('its context menu closes, the focus goes to the next row and the removal is said', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await menuOf(world, 'More for IZM-3');
    await world.elsewhere(without(id(3)));
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(rowOf(world, TADILAT));
    expect(spoken()).toContain(REMOVED);
    // The item back (someone's Undo) does not bring its menu back with it.
    await world.elsewhere(() => ITEMS);
    expect(world.view.queryByRole('menu')).toBeNull();
    await leave(world);
  });

  test('the last row’s goes to the line before it, and a List left with nothing to the page’s heading', async () => {
    const world = await open();
    rightClick(rowOf(world, RAF));
    await menuOf(world, 'More for IZM-6');
    await world.elsewhere(without(id(6)));
    expectFocusOn(stageOf(world, 'Hazırlık'));

    rowOf(world, KIRA).focus();
    await person().keyboard('{Shift>}{F10}{/Shift}');
    await menuOf(world, 'More for IZM-3');
    await world.elsewhere(() => []);
    expectFocusOn(world.view.getByRole('heading', { level: 1 }));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });

  test('its ⋯ menu, which goes with its row, leaves the focus on the next row', async () => {
    const world = await open();
    await person().click(
      within(rowOf(world, KIRA)).getByRole('button', { name: 'More for IZM-3', hidden: true }),
    );
    await menuOf(world, 'More for IZM-3');
    await world.elsewhere(without(id(3)));
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(rowOf(world, TADILAT));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });

  test('a picker its menu opened (Move to stage…) goes too, the focus to the next row', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', {
        name: 'Move to stage…',
      }),
    );
    await world.view.findByRole('listbox', { name: 'Move to stage…' });
    await world.elsewhere(without(id(3)));
    expect(world.view.queryByRole('listbox')).toBeNull();
    expectFocusOn(rowOf(world, TADILAT));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });

  test('a row someone else moves out of the filter (done, with done hidden) goes the same way', async () => {
    const world = await open({ path: '?done=hide' });
    rightClick(rowOf(world, RAF));
    await menuOf(world, 'More for IZM-6');
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(6) ? { ...each, state: 'done', statusId: DONE } : each)),
    );
    expect(world.view.queryByRole('menu') === null).toBe(true);
    expect(world.main().textContent.includes(RAF)).toBe(false);
    // Its stage, left with nothing shown, is hidden with it: the row before them both takes the focus.
    expectFocusOn(rowOf(world, TADILAT));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });

  test('a row deleted from its own menu is not said as removed', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: 'Delete' }),
    );
    const dialog = await world.view.findByRole('dialog');
    await person().click(within(dialog).getByRole('button', { name: /Delete/ }));
    await settle();
    expect(world.deleted).toEqual([id(3)]);
    expect(spoken()).not.toContain(REMOVED);
    // The row goes from under the focus: the next one takes it, never the page.
    expectFocusOn(rowOf(world, TADILAT));
    await leave(world);
  });

  test('a Delete asked, and the row deleted by someone else before it is answered: nothing is sent twice, nothing breaks', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: 'Delete' }),
    );
    const dialog = await world.view.findByRole('dialog');
    await world.elsewhere(without(id(3)));
    // The question stays where the person is: the focus is not taken from it.
    expect(dialog.contains(document.activeElement)).toBe(true);
    await person().click(within(dialog).getByRole('button', { name: /Delete/ }));
    await settle();
    expect(world.deleted).toEqual([]);
    // The question goes, and the focus to the row that was beside the item: not the List's top.
    expect(world.view.queryByRole('dialog')).toBeNull();
    expectFocusOn(rowOf(world, TADILAT));
    await leave(world);
  });

  test('a Delete asked, the row deleted by someone else, and the question dismissed: the focus goes to the next row', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: 'Delete' }),
    );
    await world.view.findByRole('dialog');
    await world.elsewhere(without(id(3)));
    expect(spoken()).toContain(REMOVED);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expectFocusOn(rowOf(world, TADILAT));
    await leave(world);
  });

  test('an entry sent for an item the server no longer has says so, and the row going leaves the focus on the next', async () => {
    const world = await open({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.')),
      },
    });
    rightClick(rowOf(world, KIRA));
    await person().click(
      within(await menuOf(world, 'More for IZM-3')).getByRole('menuitem', { name: 'Assign to me' }),
    );
    await settle();
    expect(world.view.getAllByText(/no longer available/).length).toBeGreaterThan(0);
    await world.elsewhere(without(id(3)));
    expectFocusOn(rowOf(world, TADILAT));
    // The person's own press found it gone, and was told: not said a second time.
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });

  test('a change that takes none of the chosen rows away leaves the bar’s menu open and says nothing', async () => {
    const world = await open();
    await person().click(within(rowOf(world, KIRA)).getByRole('checkbox'));
    await person().click(within(rowOf(world, RAF)).getByRole('checkbox'));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    const status = await world.view.findByRole('menu', { name: 'Status' });
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(4) ? { ...each, title: 'Tadilat (yeni)' } : each)),
    );
    expect(world.view.getByRole('menu', { name: 'Status' })).toBe(status);
    expect(status.contains(document.activeElement)).toBe(true);
    expect(spoken()).not.toContain(REMOVED);
    expect(spoken()).not.toContain('items were removed');
    await leave(world);
  });

  test('Back with a row’s menu open says nothing and keeps no place: the page before has its own', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    await menuOf(world, 'More for IZM-3');
    // The page the person came from, under this one: Back returns to it.
    const away = world.here().replace(/\/projects\/.*$/, '/projects/mine');
    const { history } = world.view.world;
    history.stack.unshift(away);
    act(() => {
      history.back();
    });
    await settle();
    expect(world.here()).toBe(away);
    expect(spoken()).not.toContain(REMOVED);
    expect(document.activeElement === world.view.queryByRole('heading', { level: 1 })).toBe(false);
    await leave(world);
  });

  test('a row merely in focus, no menu open, deleted by someone else: the focus goes quietly to the next row', async () => {
    const world = await open();
    act(() => {
      rowOf(world, KIRA).focus();
    });
    await world.elsewhere(without(id(3)));
    expectFocusOn(rowOf(world, TADILAT));
    // Nothing waited on it, so nothing is said: whether it should be is an open question, not this change's.
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });

  test('a row someone else deleted while its menu was open lets an entry pressed then do nothing', async () => {
    const world = await open();
    rightClick(rowOf(world, KIRA));
    const menu = await menuOf(world, 'More for IZM-3');
    const assign = within(menu).getByRole('menuitem', { name: 'Assign to me' });
    await world.elsewhere(without(id(3)));
    // The entry is gone with its menu: a press on what is left of it reaches nothing.
    fireEvent.click(assign);
    await settle();
    expect(world.updated).toEqual([]);
    await leave(world);
  });
});

describe('the bar’s menu whose chosen rows someone else deletes', () => {
  test('the bar goes, the focus to the row after them, and their removal is said', async () => {
    const world = await open();
    await person().click(within(rowOf(world, KIRA)).getByRole('checkbox'));
    await person().click(within(rowOf(world, TADILAT)).getByRole('checkbox'));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    await world.view.findByRole('menu', { name: 'Status' });
    await world.elsewhere(without(id(3), id(4)));
    expect(world.view.queryByRole('toolbar', { name: 'Selected items' })).toBeNull();
    expectFocusOn(stageOf(world, 'Hazırlık'));
    expect(spoken()).toContain('Those 2 items were removed');
    await leave(world);
  });

  test('one of them deleted leaves the bar and its menu for the rest', async () => {
    const world = await open();
    await person().click(within(rowOf(world, KIRA)).getByRole('checkbox'));
    await person().click(within(rowOf(world, RAF)).getByRole('checkbox'));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    await world.view.findByRole('menu', { name: 'Status' });
    await world.elsewhere(without(id(3)));
    // The menu, modal, hides the page from a screen reader while it is open: it is still open, over the bar.
    expect(world.view.getByRole('menu', { name: 'Status' })).toBeTruthy();
    expect(
      world.view.getByRole('toolbar', { name: 'Selected items', hidden: true }).textContent,
    ).toContain('1 selected');
    expect(spoken()).not.toContain(REMOVED);
    // The rest deleted too: the bar goes, said for the one it still waited on, not for both.
    await world.elsewhere(without(id(6)));
    expect(spoken()).toContain(REMOVED);
    expect(spoken()).not.toContain('Those 2 items were removed');
    await leave(world);
  });

  test('a chosen row folded away is no row its menu loses: a change elsewhere says nothing and moves nothing', async () => {
    const world = await open();
    await person().click(within(rowOf(world, KIRA)).getByRole('checkbox'));
    // Its stage folded: the row is chosen still, but drawn no more.
    await person().click(within(stageOf(world, 'Plan')).getByRole('button', { name: /^Plan/ }));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    const status = await world.view.findByRole('menu', { name: 'Status' });
    // Another row goes: the rows drawn change, as a new title alone would not have them (`drawnOrderOf`).
    await world.elsewhere(without(id(6)));
    expect(drawnRow(world, RAF)).toBe(false);
    expect(status.isConnected).toBe(true);
    expect(status.contains(document.activeElement)).toBe(true);
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });

  test('chosen rows the person sets to Done by its number, with done hidden, are their change, not said as removed', async () => {
    const world = await open({ path: '?done=hide' });
    await person().click(within(rowOf(world, RAF)).getByRole('checkbox'));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    const menu = await world.view.findByRole('menu', { name: 'Status' });
    const statuses = within(menu).getAllByRole('menuitemradio');
    const done = statuses.findIndex((radio) => radio.textContent.startsWith('Done'));
    await person().keyboard(String(done + 1));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: DONE } });
    expect(drawnRow(world, RAF)).toBe(false);
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });

  test('chosen rows the person moves under a folded item with the picker’s Enter are their move, not said as removed', async () => {
    const world = await open({
      items: [...ITEMS, item(7, { parentId: id(4), depth: 2, title: 'Montaj planı' })],
    });
    await person().click(within(rowOf(world, RAF)).getByRole('checkbox'));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Move' }));
    await world.view.findByRole('listbox', { name: 'Move' });
    await person().keyboard('Montaj{Enter}');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(7) } });
    // The item the person moved is unfolded to (G0c CO-P7), a render after it left its old place: their move, not a removal.
    expect(drawnRow(world, RAF)).toBe(true);
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });
});

describe('a Board card’s menu whose item someone else deletes', () => {
  test('closes, and the focus goes to the card left in its column', async () => {
    const world = await open({ path: '?view=board' });
    rightClick(world.view.getByRole('listitem', { name: /Raf montajı/ }));
    await menuOf(world, 'More for IZM-6');
    await world.elsewhere(without(id(6)));
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(world.view.getByRole('listitem', { name: /Açılış daveti/ }));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });

  test('a card the person moves to Done, with done hidden, leaves the focus on the card left, said as their move alone', async () => {
    const world = await open({ path: '?view=board&done=hide' });
    rightClick(world.view.getByRole('listitem', { name: /Raf montajı/ }));
    await person().click(
      within(await menuOf(world, 'More for IZM-6')).getByRole('menuitemradio', { name: /Done/ }),
    );
    await settle();
    expectFocusOn(world.view.getByRole('listitem', { name: /Açılış daveti/ }));
    expect(spoken()).not.toContain(REMOVED);
    await leave(world);
  });

  test('a Delete asked, the card deleted by someone else, and the question answered: the not-found words, the focus to the card beside it', async () => {
    const world = await open({
      path: '?view=board',
      over: {
        deleteWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.')),
      },
    });
    rightClick(world.view.getByRole('listitem', { name: /Raf montajı/ }));
    await person().click(
      within(await menuOf(world, 'More for IZM-6')).getByRole('menuitem', { name: 'Delete' }),
    );
    const dialog = await world.view.findByRole('dialog');
    await world.elsewhere(without(id(6)));
    await person().click(within(dialog).getByRole('button', { name: /Delete/ }));
    await settle();
    expect(world.view.getAllByText(/no longer available/).length).toBeGreaterThan(0);
    expectFocusOn(world.view.getByRole('listitem', { name: /Açılış daveti/ }));
    await leave(world);
  });

  test('a Delete asked from the bar, its card deleted by someone else, and the question answered: the focus to the card nearest it', async () => {
    const world = await open({ path: '?view=board' });
    const card = (name: RegExp): HTMLElement => world.view.getByRole('listitem', { name });
    await person().click(within(card(/Kira sözleşmesi/)).getByRole('checkbox', { hidden: true }));
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: /Delete/ }));
    const dialog = await world.view.findByRole('dialog');
    await world.elsewhere(without(id(3)));
    await person().click(within(dialog).getByRole('button', { name: /Delete/ }));
    await settle();
    expect(world.deleted).toEqual([]);
    // Its column emptied: the card before it in the board's reading order, not the board's first card.
    expectFocusOn(card(/Tadilat firması/));
    await leave(world);
  });

  test('a card among several chosen, deleted, takes the menu for them all with it', async () => {
    const world = await open({ path: '?view=board' });
    const card = (name: RegExp): HTMLElement => world.view.getByRole('listitem', { name });
    await person().click(within(card(/Raf montajı/)).getByRole('checkbox', { hidden: true }));
    await person().click(within(card(/Açılış daveti/)).getByRole('checkbox', { hidden: true }));
    rightClick(card(/Raf montajı/));
    await menuOf(world, 'Actions for 2 items');
    await world.elsewhere(without(id(6)));
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(card(/Açılış daveti/));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });
});

describe('a long Board column’s card whose item someone else deletes', () => {
  /** `count` cards under one parent, in one column: from 200 a column is drawn in a window (`WINDOW_ALL_BELOW`). */
  const boxes = (count: number): readonly SnapshotItem[] => [
    ...ITEMS,
    ...Array.from({ length: count }, (_, at) =>
      item(100 + at, { parentId: id(2), depth: 2, title: `Koli ${String(at + 1)}` }),
    ),
  ];
  const boxCard = (world: World, n: number): HTMLElement => {
    const found = [...world.main().querySelectorAll<HTMLElement>('[data-item-id]')].find(
      (card) => card.dataset['itemId'] === id(100 + n - 1),
    );
    if (found === undefined) throw new Error(`Koli ${String(n)} is not drawn`);
    return found;
  };

  for (const count of [250, 200]) {
    test(`in a column of ${String(count)}, the first card’s menu gone leaves the focus on the second`, async () => {
      const world = await open({ path: '?view=board', items: boxes(count) });
      rightClick(boxCard(world, 1));
      await world.view.findByRole('menu');
      await world.elsewhere(without(id(100)));
      expect(world.view.queryByRole('menu')).toBeNull();
      // A windowed column focuses the card's row, which holds it; a column drawn whole focuses the card.
      const active = document.activeElement;
      const focused =
        active?.closest<HTMLElement>('[data-item-id]') ??
        active?.querySelector<HTMLElement>(':scope > [data-item-id]');
      expect(focused?.dataset['itemId']).toBe(id(101));
      expect(spoken()).toContain(REMOVED);
      await leave(world);
    });
  }
});

describe('a Timeline row’s menu whose item someone else deletes', () => {
  test('closes, and the focus goes to the next row', async () => {
    await import('../views/timeline-view');
    const world = await open({ path: '?view=timeline' });
    rightClick(world.view.getByRole('row', { name: /^IZM-3 / }));
    await menuOf(world, 'More for IZM-3');
    await world.elsewhere(without(id(3)));
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(world.view.getByRole('row', { name: /^IZM-4 / }));
    expect(spoken()).toContain(REMOVED);
    await leave(world);
  });
});
