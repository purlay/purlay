/**
 * Choosing many cards on the Board (D-416), by the List's rule and with the List's bar: ⌘ or Ctrl with a click, Shift with a
 * click for a range in the card's column, the card's box, and the keys (Space, Shift+Space, Shift+↑/↓, Ctrl or ⌘ A, Escape);
 * a drag of a chosen card carries every chosen card as one change with one Undo; a phone holds a card to choose it.
 */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { LONG_PRESS_MS } from '../../../ui/long-press';
import {
  DOING,
  DONE,
  STAGE,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  jest.useRealTimers();
  await clearToasts();
});

// To do: Kira, Raf, Tabela (in that order); In progress: Kasa, Işık; Done: Stok. A stage holds them all and has no card.
const ITEMS: readonly SnapshotItem[] = [
  item(1, { typeId: STAGE, title: 'Plan' }),
  item(2, { parentId: id(1), depth: 2, rank: 'a', title: 'Kira sözleşmesi' }),
  item(3, { parentId: id(1), depth: 2, rank: 'b', title: 'Raf montajı' }),
  item(4, { parentId: id(1), depth: 2, rank: 'c', title: 'Tabela tasarımı' }),
  item(5, { parentId: id(1), depth: 2, rank: 'd', title: 'Kasa kurulumu', statusId: DOING }),
  item(6, {
    parentId: id(1),
    depth: 2,
    rank: 'e',
    title: 'Işık planı',
    statusId: DOING,
    assigneeId: IDS.me,
  }),
  item(7, {
    parentId: id(1),
    depth: 2,
    rank: 'f',
    title: 'Stok sayımı',
    statusId: DONE,
    state: 'done',
  }),
];

const board = (options: Parameters<typeof open>[0] = {}): Promise<World> =>
  open({ path: '?view=board', items: ITEMS, ...options });

const cardOf = (world: World, title: string): HTMLElement => {
  const found = [...world.main().querySelectorAll<HTMLElement>('[data-board-card]')].find((card) =>
    card.textContent.includes(title),
  );
  if (found === undefined) throw new Error(`no card ${title}`);
  return found;
};

const boxOf = (world: World, title: string): HTMLElement =>
  within(cardOf(world, title)).getByRole('checkbox', { name: `Select ${title}` });

/** What the bar says is chosen, or null without a bar. */
const counted = (world: World): string | null =>
  world.view.queryByRole('toolbar', { name: 'Selected items' })?.querySelector('span')
    ?.textContent ?? null;

/** What was sent for each change, without the edit-conflict guard every change carries. */
const sent = (world: World): { readonly itemId: string; readonly request: object }[] =>
  world.updated.map(({ itemId, request }) => ({
    itemId,
    request: Object.fromEntries(
      Object.entries(request).filter(([key]) => key !== 'expectedUpdatedAt'),
    ),
  }));

const isChosen = (world: World, title: string): boolean =>
  cardOf(world, title).getAttribute('aria-label')?.includes(', selected') === true;

const click = async (world: World, title: string, init: MouseEventInit = {}): Promise<void> => {
  fireEvent.click(cardOf(world, title), init);
  await settle();
};

const focusOn = (world: World, title: string): void => {
  act(() => {
    cardOf(world, title).focus();
  });
};

describe('choosing cards with the pointer', () => {
  test('⌘-click chooses a card without opening it, ticks its box and says so; again lets it go; a plain click opens', async () => {
    const world = await board();
    const before = world.here();
    await click(world, 'Raf montajı', { metaKey: true });
    expect(counted(world)).toBe('1 selected');
    expect(world.here()).toBe(before);
    expect(boxOf(world, 'Raf montajı').getAttribute('aria-checked')).toBe('true');
    // Its state is said with its name, and drawn as a thicker line, not the tint alone.
    expect(cardOf(world, 'Raf montajı').getAttribute('aria-label')).toContain(', selected');
    expect(cardOf(world, 'Raf montajı').className).toContain('inset-ring-2');
    // While one is chosen every card shows its box; ticked only on the chosen one.
    expect(boxOf(world, 'Kasa kurulumu').getAttribute('aria-checked')).toBe('false');
    expect(
      boxOf(world, 'Kasa kurulumu').closest('[data-card-choose]')?.getAttribute('data-card-choose'),
    ).toBe('shown');

    await click(world, 'Raf montajı', { metaKey: true });
    expect(counted(world)).toBeNull();
    expect(
      boxOf(world, 'Kasa kurulumu').closest('[data-card-choose]')?.getAttribute('data-card-choose'),
    ).toBe('rest');

    await click(world, 'Raf montajı');
    expect(world.here()).toContain(`item=${id(3)}`);
    await leave(world);
  });

  test('Ctrl-click chooses as ⌘ does; with cards chosen a plain click still opens the card at a desk', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { ctrlKey: true });
    await click(world, 'Kasa kurulumu', { ctrlKey: true });
    expect(counted(world)).toBe('2 selected');
    await click(world, 'Stok sayımı');
    expect(world.here()).toContain(`item=${id(7)}`);
    expect(counted(world)).toBe('2 selected');
    await leave(world);
  });

  test('Shift-click chooses from the last card chosen to it in its column; an anchor in another column chooses it alone', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Tabela tasarımı', { shiftKey: true });
    expect(
      ['Kira sözleşmesi', 'Raf montajı', 'Tabela tasarımı'].map((t) => isChosen(world, t)),
    ).toEqual([true, true, true]);
    await click(world, 'Işık planı', { shiftKey: true });
    expect(isChosen(world, 'Işık planı')).toBe(true);
    // The range did not run through Kasa, the card between in its own column.
    expect(isChosen(world, 'Kasa kurulumu')).toBe(false);
    expect(counted(world)).toBe('4 selected');
    await leave(world);
  });

  test('a card’s box chooses it, Shift on the box a range, and a press on it never starts a drag or opens the card', async () => {
    const world = await board();
    const before = world.here();
    await person().click(boxOf(world, 'Kira sözleşmesi'));
    await settle();
    expect(counted(world)).toBe('1 selected');
    fireEvent.click(boxOf(world, 'Tabela tasarımı'), { shiftKey: true });
    await settle();
    expect(counted(world)).toBe('3 selected');
    expect(world.here()).toBe(before);
    await leave(world);
  });

  test('two quick ⌘-clicks choose and let go: they never open the title for renaming', async () => {
    const world = await board();
    const card = cardOf(world, 'Raf montajı');
    fireEvent.click(card, { metaKey: true });
    fireEvent.click(card, { metaKey: true });
    fireEvent.doubleClick(card, { metaKey: true });
    await settle();
    expect(within(cardOf(world, 'Raf montajı')).queryByRole('textbox')).toBeNull();
    // A plain double click still renames.
    fireEvent.doubleClick(cardOf(world, 'Raf montajı'));
    await settle();
    expect(within(cardOf(world, 'Raf montajı')).getByRole('textbox')).toBeDefined();
    await leave(world);
  });

  test('a guest has no boxes and chooses nothing: ⌘-click opens the card as a click does', async () => {
    const world = await board({ guest: true });
    expect(within(world.main()).queryAllByRole('checkbox')).toHaveLength(0);
    await click(world, 'Raf montajı', { metaKey: true });
    expect(counted(world)).toBeNull();
    expect(world.here()).toContain(`item=${id(3)}`);
    focusOn(world, 'Kira sözleşmesi');
    await person().keyboard(' ');
    expect(counted(world)).toBeNull();
    await leave(world);
  });
});

describe('choosing cards with the keys', () => {
  test('Space chooses the focused card and again lets it go; Shift+Space chooses from the last one chosen', async () => {
    const world = await board();
    focusOn(world, 'Kira sözleşmesi');
    await person().keyboard(' ');
    expect(counted(world)).toBe('1 selected');
    await person().keyboard(' ');
    expect(counted(world)).toBeNull();
    await person().keyboard(' ');
    focusOn(world, 'Tabela tasarımı');
    await person().keyboard('{Shift>} {/Shift}');
    expect(counted(world)).toBe('3 selected');
    await leave(world);
  });

  test('Shift+↓ grows the range down the column with the focus, Shift+↑ back; at the column’s end it stays', async () => {
    const world = await board();
    focusOn(world, 'Kira sözleşmesi');
    await person().keyboard('{Shift>}{ArrowDown}{ArrowDown}{ArrowDown}{/Shift}');
    expect(counted(world)).toBe('3 selected');
    expectFocusOn(cardOf(world, 'Tabela tasarımı'));
    focusOn(world, 'Kasa kurulumu');
    await person().keyboard('{Shift>}{ArrowUp}{/Shift}');
    // Kasa is first in its column: nothing above to grow to, and the focus stays.
    expect(counted(world)).toBe('3 selected');
    expectFocusOn(cardOf(world, 'Kasa kurulumu'));
    await leave(world);
  });

  test('Ctrl or ⌘ A chooses the focused card’s column alone; Escape lets them go, and a second Escape is the page’s', async () => {
    const world = await board();
    await click(world, 'Stok sayımı', { metaKey: true });
    focusOn(world, 'Kasa kurulumu');
    await person().keyboard('{Control>}a{/Control}');
    expect(counted(world)).toBe('2 selected');
    expect(isChosen(world, 'Stok sayımı')).toBe(false);
    focusOn(world, 'Raf montajı');
    await person().keyboard('{Meta>}a{/Meta}');
    expect(counted(world)).toBe('3 selected');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      cardOf(world, 'Raf montajı').dispatchEvent(escape);
    });
    await settle();
    expect(escape.defaultPrevented).toBe(true);
    expect(counted(world)).toBeNull();
    const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      cardOf(world, 'Raf montajı').dispatchEvent(again);
    });
    expect(again.defaultPrevented).toBe(false);
    await leave(world);
  });

  test('a number still moves only the focused card, and the arrows still walk the cards while some are chosen', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    focusOn(world, 'Raf montajı');
    await person().keyboard('{ArrowRight}');
    expectFocusOn(cardOf(world, 'Işık planı'));
    await person().keyboard('3');
    await settle();
    expect(sent(world)).toEqual([{ itemId: id(6), request: { status: DONE } }]);
    await leave(world);
  });
});

describe('the bar over chosen cards', () => {
  test('Status changes every chosen card at once, said once with one Undo, and they stay chosen', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^Done/ }));
    await settle();
    expect(world.updated.map((each) => each.itemId).toSorted()).toEqual([id(2), id(5)].toSorted());
    expect(await world.view.findByText('Moved 2 items to Done')).toBeDefined();
    expect(counted(world)).toBe('2 selected');
    await leave(world);
  });

  test('Move puts the chosen cards in the order they stood in, though the first change is slow to arrive', async () => {
    const world = await board({
      items: [...ITEMS, item(8, { typeId: STAGE, title: 'Hazırlık' })],
      // Sent beside the others, it would reach the server after them.
      arrives: async (itemId) => {
        if (itemId === id(2))
          for (let turn = 0; turn < 3; turn += 1)
            await new Promise((resolve) => {
              setTimeout(resolve, 0);
            });
      },
    });
    const three = ['Kira sözleşmesi', 'Raf montajı', 'Tabela tasarımı'];
    for (const title of three) await click(world, title, { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    expect(await world.view.findByText('Moved 3 items to Hazırlık')).toBeDefined();
    const cards = [...world.main().querySelectorAll('[data-board-card]')].flatMap(
      (card) => three.find((title) => card.textContent.includes(title)) ?? [],
    );
    expect(cards).toEqual(three);
    await leave(world);
  });

  test('Clear ends the choice and gives the focus back to a chosen card', async () => {
    const world = await board();
    focusOn(world, 'Raf montajı');
    await person().keyboard(' ');
    await person().click(world.view.getByRole('button', { name: 'Clear selection' }));
    await settle();
    expect(counted(world)).toBeNull();
    expectFocusOn(cardOf(world, 'Raf montajı'));
    await leave(world);
  });

  test('Delete puts every chosen card in the trash at once and leaves the focus on a card still there', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Raf montajı', { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(world.deleted.toSorted()).toEqual([id(2), id(3)].toSorted());
    await waitFor(() => {
      expectFocusOn(cardOf(world, 'Tabela tasarımı'));
    });
    expect(counted(world)).toBeNull();
    await leave(world);
  });

  test('after a delete the focus skips a card that goes with a chosen parent', async () => {
    const world = await board({
      items: ITEMS.map((each) =>
        each.id === id(3) ? { ...each, parentId: id(2), depth: 3 } : each,
      ),
    });
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(world.deleted).toEqual([id(2)]);
    await waitFor(() => {
      expectFocusOn(cardOf(world, 'Tabela tasarımı'));
    });
    await leave(world);
  });

  test('with its column emptied by a delete the focus is on the Board’s first card, not beside one that went with its parent', async () => {
    // Işık goes with Kasa and leaves nothing in progress: the card nearest to it would be Tabela.
    const world = await board({
      items: ITEMS.map((each) =>
        each.id === id(6) ? { ...each, parentId: id(5), depth: 3 } : each,
      ),
    });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    await click(world, 'Stok sayımı', { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(counted(world)).toBeNull();
    await waitFor(() => {
      expectFocusOn(cardOf(world, 'Kira sözleşmesi'));
    });
    await leave(world);
  });

  test('a delete refused in part keeps the card left chosen, with Retry, and the focus on the bar', async () => {
    const world = await board({
      items: ITEMS.map((each) =>
        each.id === id(3) ? { ...each, parentId: id(2), depth: 3 } : each,
      ),
      over: {
        deleteWorkItem: (_workspace, itemId) =>
          itemId === id(6)
            ? Promise.reject(new ApiError(403, 'FORBIDDEN', 'No.'))
            : Promise.resolve({ deletionId: itemId, subItems: 1 }),
      },
    });
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Işık planı', { metaKey: true });
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(counted(world)).toBe('1 selected');
    expect(bar.textContent).toContain('1 could not be deleted');
    expect(within(bar).getByRole('button', { name: 'Retry' })).toBeDefined();
    expect(world.view.getByText(/IZM-6/, { selector: '[data-work-toasts] *' })).toBeDefined();
    expect(bar.contains(document.activeElement)).toBe(true);
    await leave(world);
  });

  test('a card that is no longer drawn (its column folded) is not counted or acted on', async () => {
    localStorage.clear();
    const world = await board();
    await click(world, 'Stok sayımı', { metaKey: true });
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    expect(counted(world)).toBe('2 selected');
    const done = world.main().querySelector<HTMLElement>(`section[data-board-column="${DONE}"]`);
    if (done === null) throw new Error('no Done column');
    const menu = done.querySelector<HTMLElement>('[data-column-menu]');
    if (menu === null) throw new Error('no column menu');
    await person().click(menu);
    await person().click(await world.view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    expect(counted(world)).toBe('1 selected');
    localStorage.clear();
    await leave(world);
  });
});

describe('the context menu over chosen cards (D-417)', () => {
  const rightClick = (world: World, title: string): void => {
    fireEvent.contextMenu(cardOf(world, title), { clientX: 120, clientY: 80, button: 2 });
  };

  test('a right click on a chosen card acts on every chosen card, as the bar does', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Işık planı', { metaKey: true });
    rightClick(world, 'Kira sözleşmesi');
    const menu = await world.view.findByRole('menu', { name: 'Actions for 2 items' });
    expect(within(menu).getByText('2 selected')).toBeTruthy();
    // Işık is the viewer's already: only Kira is given, and said as one.
    await person().click(within(menu).getByRole('menuitem', { name: 'Assign to me' }));
    await settle();
    expect(sent(world)).toEqual([{ itemId: id(2), request: { assigneeId: IDS.me } }]);
    expect((await world.view.findAllByText('Assigned 1 item to you')).length).toBeGreaterThan(0);
    expect(counted(world)).toBe('2 selected');

    rightClick(world, 'Işık planı');
    await person().click(
      within(await world.view.findByRole('menu', { name: 'Actions for 2 items' })).getByRole(
        'menuitem',
        { name: 'Delete' },
      ),
    );
    await settle();
    expect(world.deleted.toSorted()).toEqual([id(2), id(6)].toSorted());
    expect(counted(world)).toBeNull();
    await leave(world);
  });

  test('a right click on a card outside the choice acts on that card alone and leaves the choice as it is', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    rightClick(world, 'Raf montajı');
    const menu = await world.view.findByRole('menu', { name: 'More for IZM-3' });
    await person().click(within(menu).getByRole('menuitem', { name: 'Assign to me' }));
    await settle();
    expect(sent(world)).toEqual([{ itemId: id(3), request: { assigneeId: IDS.me } }]);
    expect(counted(world)).toBe('2 selected');
    expect(isChosen(world, 'Raf montajı')).toBe(false);
    // The choosing paths carry on after the menu: ⌘-click, Shift-click and Space.
    await click(world, 'Raf montajı', { metaKey: true });
    expect(counted(world)).toBe('3 selected');
    await click(world, 'Tabela tasarımı', { shiftKey: true });
    expect(counted(world)).toBe('4 selected');
    focusOn(world, 'Tabela tasarımı');
    await person().keyboard(' ');
    expect(counted(world)).toBe('3 selected');
    await leave(world);
  });

  test('one card chosen alone opens its own menu, and Shift+F10 on a chosen card opens the menu for them all', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    rightClick(world, 'Kira sözleşmesi');
    expect(await world.view.findByRole('menu', { name: 'More for IZM-2' })).toBeTruthy();
    await person().keyboard('{Escape}');
    await settle();
    await click(world, 'Raf montajı', { metaKey: true });
    focusOn(world, 'Raf montajı');
    await person().keyboard('{Shift>}{F10}{/Shift}');
    expect(await world.view.findByRole('menu', { name: 'Actions for 2 items' })).toBeTruthy();
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(cardOf(world, 'Raf montajı'));
    await leave(world);
  });
});

describe('a drag of a chosen card', () => {
  /** Lays the wells side by side, 300px apart, as happy-dom draws nothing: the drop lands by the pointer's x (D-418). */
  const layOut = (world: World): void => {
    const bodies = [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')];
    bodies.forEach((body, at) => {
      Object.defineProperty(body, 'getBoundingClientRect', {
        configurable: true,
        value: () => new DOMRect(at * 300, 0, 280, 800),
      });
    });
  };
  const drag = async (world: World, title: string, toX: number, letGo = true): Promise<void> => {
    layOut(world);
    fireEvent.pointerDown(cardOf(world, title), {
      button: 0,
      pointerType: 'mouse',
      clientX: 40,
      clientY: 40,
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 60 }));
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: toX, clientY: 100 }));
    });
    if (!letGo) return;
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: toX, clientY: 100 }));
    });
    await settle();
  };

  /** The browser may hand over the last moves and the release before React has drawn any of them (#1952). */
  const beforeDrawn = async (events: readonly (readonly [string, number])[]): Promise<void> => {
    act(() => {
      for (const [type, x] of events)
        window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 100 }));
    });
    await settle();
  };

  test('let go before its last move is drawn, it lands under the pointer, not in the column it was drawn over', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Raf montajı', { metaKey: true });
    // Drawn over In progress, the column on the way.
    await drag(world, 'Kira sözleşmesi', 350, false);
    await beforeDrawn([
      ['pointermove', 650],
      ['pointerup', 650],
    ]);
    expect(sent(world).map((each) => each.request)).toEqual([{ status: DONE }, { status: DONE }]);
    await leave(world);
  });

  test('picked up and let go before anything is drawn, it lands, and nothing stays lifted', async () => {
    const world = await board();
    layOut(world);
    const press = { button: 0, pointerType: 'mouse', clientX: 40, clientY: 40 };
    fireEvent.pointerDown(cardOf(world, 'Kira sözleşmesi'), press);
    await beforeDrawn([
      ['pointermove', 60],
      ['pointermove', 650],
      ['pointerup', 650],
    ]);
    expect(world.view.container.querySelectorAll('[data-lifted-card]').length).toBe(0);
    expect(sent(world).map((each) => each.request)).toEqual([{ status: DONE }]);
    await leave(world);
  });

  test('let go past its last move, it lands where it was let go (#1952)', async () => {
    const world = await board();
    await drag(world, 'Kira sözleşmesi', 350, false);
    await beforeDrawn([['pointerup', 650]]);
    expect(sent(world).map((each) => each.request)).toEqual([{ status: DONE }]);
    await leave(world);
  });

  test('taken from the pointer by the system, it goes back and nothing is sent', async () => {
    const world = await board();
    await drag(world, 'Kira sözleşmesi', 650, false);
    await beforeDrawn([['pointercancel', 650]]);
    expect(world.view.container.querySelectorAll('[data-lifted-card]').length).toBe(0);
    expect(sent(world)).toEqual([]);
    await leave(world);
  });

  test('a finger carries no card: its press is the board’s scroll', async () => {
    const world = await board();
    layOut(world);
    const press = { button: 0, pointerType: 'touch', clientX: 40, clientY: 40 };
    fireEvent.pointerDown(cardOf(world, 'Kira sözleşmesi'), press);
    await beforeDrawn([
      ['pointermove', 350],
      ['pointerup', 650],
    ]);
    expect(sent(world)).toEqual([]);
    await leave(world);
  });

  test('carries every chosen card, shown stacked with how many, and moves them to the column as one change with one Undo', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    await drag(world, 'Kira sözleşmesi', 650, false);
    const lifted = world.view.container.querySelector<HTMLElement>('[data-lifted-card]');
    expect(lifted?.querySelector('[data-carried-count]')?.textContent).toBe('2');
    // Both stay faint in their places while they are carried.
    expect(cardOf(world, 'Kasa kurulumu').style.opacity).not.toBe('');
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 650, clientY: 100 }));
    });
    await settle();
    expect(sent(world).map((each) => each.request)).toEqual([{ status: DONE }, { status: DONE }]);
    expect(await world.view.findByText('Moved 2 items to Done')).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(
      sent(world)
        .slice(2)
        .map((each) => each.request),
    ).toEqual([{ status: TODO }, { status: DOING }]);
    await leave(world);
  });

  test('let go on its own column, the cards stay where they are', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    await drag(world, 'Kira sözleşmesi', 50);
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a card that is not chosen goes alone, the chosen ones left where they are', async () => {
    const world = await board();
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Kasa kurulumu', { metaKey: true });
    await drag(world, 'Raf montajı', 650);
    expect(sent(world)).toEqual([{ itemId: id(3), request: { status: DONE } }]);
    await leave(world);
  });

  test('by person, the chosen cards dropped on Nobody are given to nobody, said in one toast', async () => {
    const world = await open({ path: '?view=board&group=assignee', items: ITEMS });
    await click(world, 'Işık planı', { metaKey: true });
    await click(world, 'Raf montajı', { metaKey: true });
    // Dogancan's column first, then Nobody's.
    await drag(world, 'Işık planı', 350);
    expect(sent(world).map((each) => each.request)).toEqual([{ assigneeId: null }]);
    expect(await world.view.findByText('Unassigned 1 item')).toBeDefined();
    await leave(world);
  });

  test('by person, dropped on someone, they are given to them', async () => {
    const world = await open({ path: '?view=board&group=assignee', items: ITEMS });
    await click(world, 'Kira sözleşmesi', { metaKey: true });
    await click(world, 'Raf montajı', { metaKey: true });
    await drag(world, 'Kira sözleşmesi', 50);
    expect(sent(world).map((each) => each.request)).toEqual([
      { assigneeId: IDS.me },
      { assigneeId: IDS.me },
    ]);
    expect(await world.view.findByText('Assigned 2 items to Dogancan')).toBeDefined();
    await leave(world);
  });
});

/** Runs `body` on a phone's width: the width queries match. */
const onPhone = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query.includes('max-width') || query.startsWith('(width <'),
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList,
  });
  try {
    await body();
  } finally {
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

describe('choosing cards on a phone', () => {
  const hold = async (world: World, title: string, ms: number): Promise<void> => {
    const target = cardOf(world, title);
    jest.useFakeTimers();
    fireEvent.pointerDown(target, { button: 0, pointerType: 'touch', clientX: 20, clientY: 20 });
    act(() => {
      jest.advanceTimersByTime(ms);
    });
    fireEvent.pointerUp(target, { pointerType: 'touch' });
    fireEvent.click(target);
    // The task a moved focus asks for runs on the page's clock: left waiting, it stops the real clock's next timer.
    act(() => {
      jest.advanceTimersByTime(1);
    });
    jest.useRealTimers();
    await settle();
  };

  test('a held card is chosen without opening; a tap then chooses another; Clear ends it and a tap opens again', async () => {
    await onPhone(async () => {
      const world = await board();
      const before = world.here();
      await hold(world, 'Raf montajı', LONG_PRESS_MS);
      expect(counted(world)).toBe('1 selected');
      expect(world.here()).toBe(before);
      // The board ends above the sheet while it is up.
      const region = cardOf(world, 'Raf montajı').closest<HTMLElement>('[role="region"]');
      expect(region?.style.marginBottom).toContain('var(--size-touch)');
      await click(world, 'Kasa kurulumu');
      expect(counted(world)).toBe('2 selected');
      expect(world.here()).toBe(before);
      // A double tap while choosing is two choices, not a rename.
      fireEvent.doubleClick(cardOf(world, 'Kasa kurulumu'));
      await settle();
      expect(within(cardOf(world, 'Kasa kurulumu')).queryByRole('textbox')).toBeNull();
      await person().click(world.view.getByRole('button', { name: 'Clear selection' }));
      await settle();
      expect(counted(world)).toBeNull();
      await click(world, 'Kasa kurulumu');
      expect(world.here()).toContain(`item=${id(5)}`);
      await leave(world);
    });
  });

  test('a short press is a tap that opens, and a hold that drifts is a scroll: neither chooses', async () => {
    await onPhone(async () => {
      const world = await board();
      await hold(world, 'Raf montajı', LONG_PRESS_MS - 100);
      expect(counted(world)).toBeNull();
      expect(world.here()).toContain(`item=${id(3)}`);
      await leave(world);
    });
  });
});
