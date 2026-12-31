/**
 * The Board cut across its columns (D-542, #2286) on the project's screen: its bands under the List's group heads, folded and
 * walked by the keys, their cards chosen; the columns hidden, with a limit or folded; an item made in one; a card carried past
 * its band; somebody else's change. In happy-dom nothing is laid out, so what is drawn of thousands is the measuring e2e's.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { ProjectField, ProjectViewsReceived } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DOING,
  DONE,
  PROJECT,
  PROJECT_ID,
  TASK,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

const FOLDS = `purlay.projects.folds.${IDS.me}.${PROJECT_ID}.board:assignee`;
beforeEach(() => {
  localStorage.removeItem(FOLDS);
});
afterEach(async () => {
  await clearToasts();
});

const BY_PERSON = '?view=board&subgroup=assignee';
// Dogancan: 1 to do, 4 in progress. Ayşe: 3 done. Nobody: 2 and 5 to do.
const ITEMS = [
  item(1, { rank: 'a', title: 'Kira sözleşmesi', assigneeId: IDS.me }),
  item(2, { rank: 'b', title: 'Raf montajı' }),
  item(3, { rank: 'c', title: 'Tabela', assigneeId: IDS.alice, statusId: DONE, state: 'done' }),
  item(4, { rank: 'd', title: 'Kasa kurulumu', assigneeId: IDS.me, statusId: DOING }),
  item(5, { rank: 'e', title: 'Stok sayımı' }),
];

const bands = (world: World): HTMLElement[] => [
  ...world.main().querySelectorAll<HTMLElement>('[data-board-band]'),
];
const names = (world: World): string[] =>
  bands(world).map((band) => band.getAttribute('aria-label') ?? '');
const band = (world: World, name: string): HTMLElement =>
  must(bands(world).find((each) => each.getAttribute('aria-label') === name));
const head = (world: World, name: string): HTMLElement =>
  must(band(world, name).querySelector<HTMLElement>('[data-band-head] button'));
const cardsIn = (box: Element): string[] =>
  [...box.querySelectorAll<HTMLElement>('[data-item-id]')].map(
    (card) => card.dataset['itemId'] ?? '',
  );
const card = (world: World, n: number): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-item-id="${id(n)}"]`));
const cell = (world: World, name: string, column: string): HTMLElement =>
  must(band(world, name).querySelector<HTMLElement>(`[data-board-cell="${column}"]`));
const press = (element: HTMLElement, key: string): void => {
  fireEvent.keyDown(element, { key });
};
/** Closes the item panel, which is gone when its slide ends. */
const closePanel = async (world: World): Promise<void> => {
  const panel = must(world.view.container.querySelector<HTMLElement>('[data-item-panel]'));
  await person().click(within(panel).getByRole('button', { name: 'Close' }));
  fireEvent.animationEnd(panel);
  await waitFor(() => {
    expect(world.here()).not.toContain('item=');
  });
};

describe('a Board cut across its columns', () => {
  test('has a band for each person with a card, nobody’s last, each card in its column there, and the columns’ heads once', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    expect(names(world)).toEqual(['Dogancan', 'Ayşe Yılmaz', 'Nobody']);
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    expect(cardsIn(cell(world, 'Dogancan', DOING))).toEqual([id(4)]);
    expect(cardsIn(cell(world, 'Dogancan', DONE))).toEqual([]);
    expect(cardsIn(cell(world, 'Nobody', TODO))).toEqual([id(2), id(5)]);
    expect(
      [...world.main().querySelectorAll('section[data-board-column]')].map((column) =>
        column.getAttribute('aria-label'),
      ),
    ).toEqual(['To do, 3 items', 'In progress, 1 item', 'Done, 1 item']);
    await leave(world);
  });

  test('is the Board of today where nothing cuts it, and where its columns are that already or a date is asked', async () => {
    for (const path of [
      '?view=board',
      '?view=board&subgroup=status',
      '?view=board&subgroup=due',
      '?view=board&group=assignee&subgroup=assignee',
    ]) {
      const world = await open({ path, items: ITEMS });
      expect({ path, bands: names(world) }).toEqual({ path, bands: [] });
      expect(world.main().querySelector('[data-board-heads]')).toBeNull();
      await leave(world);
    }
  });

  test('with no card at all its columns stand as on any Board, to take the first', async () => {
    const world = await open({ path: `${BY_PERSON}&q=yokboyle`, items: [] });
    expect(names(world)).toEqual([]);
    await leave(world);
  });

  test('a band folds by its head, is kept folded, and opens again', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Dogancan'));
    expect(head(world, 'Dogancan').getAttribute('aria-expanded')).toBe('false');
    expect(cardsIn(band(world, 'Dogancan'))).toEqual([]);
    expect(cardsIn(band(world, 'Nobody'))).toEqual([id(2), id(5)]);
    await leave(world);
    const again = await open({ path: BY_PERSON, items: ITEMS });
    expect(cardsIn(band(again, 'Dogancan'))).toEqual([]);
    await person().click(head(again, 'Dogancan'));
    expect(cardsIn(band(again, 'Dogancan'))).toEqual([id(1), id(4)]);
    await leave(again);
  });

  test('the arrows walk a band’s cards and the heads between them; ← folds a head and → opens it', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    act(() => {
      card(world, 1).focus();
    });
    press(card(world, 1), 'ArrowRight');
    await settle();
    expectFocusOn(card(world, 4));
    press(card(world, 4), 'ArrowUp');
    await settle();
    expectFocusOn(head(world, 'Dogancan'));
    press(head(world, 'Dogancan'), 'ArrowLeft');
    await settle();
    expect(cardsIn(band(world, 'Dogancan'))).toEqual([]);
    press(head(world, 'Dogancan'), 'ArrowDown');
    await settle();
    expectFocusOn(head(world, 'Ayşe Yılmaz'));
    press(head(world, 'Ayşe Yılmaz'), 'ArrowUp');
    await settle();
    expectFocusOn(head(world, 'Dogancan'));
    press(head(world, 'Dogancan'), 'ArrowRight');
    await settle();
    expect(cardsIn(band(world, 'Dogancan'))).toEqual([id(1), id(4)]);
    // One tab stop, wherever the person is.
    expect(
      world.main().querySelectorAll('[data-board-row] [data-item-id][tabindex="0"]'),
    ).toHaveLength(0);
    expect(head(world, 'Dogancan').tabIndex).toBe(0);
    await leave(world);
  });

  test('a hidden column’s cards take no band of their own, and the way back to the column stays; shown again, the band is', async () => {
    const world = await open({ path: `${BY_PERSON}&lanes=${DONE}`, items: ITEMS });
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    expect(world.main().querySelector(`[data-board-cell="${DONE}"]`)).toBeNull();
    const way = must(world.main().querySelector<HTMLElement>('[data-hidden-lanes] button'));
    expect(way.textContent).toBe('1 hidden column');
    await person().click(way);
    await person().click(await world.view.findByRole('menuitem', { name: /^Show Done/ }));
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Ayşe Yılmaz', 'Nobody']);
    await leave(world);
  });

  test('a card moved by someone else goes to its band; one left with none goes away', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(3) ? { ...each, assigneeId: IDS.me } : each)),
    );
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    expect(cardsIn(cell(world, 'Dogancan', DONE))).toEqual([id(3)]);
    await leave(world);
  });

  test('an item made at a column’s head is shown in the band it lands in, opened for it, and said', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Nobody'));
    expect(cardsIn(band(world, 'Nobody'))).toEqual([]);
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'Add an item to To do' }));
    await person().type(main.getByRole('textbox', { name: 'New item title' }), 'Yeni iş{Enter}');
    await settle();
    expect(head(world, 'Nobody').getAttribute('aria-expanded')).toBe('true');
    expect(cardsIn(band(world, 'Nobody'))).toHaveLength(3);
    await world.view.findByText('Yeni iş is in the Nobody group');
    // Escape puts the column's line away.
    await person().keyboard('{Escape}');
    await settle();
    expect(main.queryByRole('textbox', { name: 'New item title' })).toBeNull();
    await leave(world);
  });

  test('a list pasted at a column’s head opens the band it lands in', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Nobody'));
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'Add an item to To do' }));
    await person().click(main.getByRole('textbox', { name: 'New item title' }));
    await person().paste('Bir\nİki');
    await settle();
    await person().click(world.view.getByRole('button', { name: 'Make 2' }));
    await settle();
    expect(head(world, 'Nobody').getAttribute('aria-expanded')).toBe('true');
    expect(cardsIn(band(world, 'Nobody'))).toHaveLength(4);
    await leave(world);
  });

  test('a folded column is a strip at the head and draws no card in any band; the strip opens it again', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'More for To do' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    expect(cardsIn(world.main())).toEqual([id(4), id(3)]);
    await person().click(main.getByRole('button', { name: /^To do, 3 items\. Expand column$/ }));
    await settle();
    expect(cardsIn(world.main())).toEqual([id(1), id(4), id(3), id(2), id(5)]);
    await leave(world);
  });

  test('Show all columns in the hidden columns’ menu brings each back, and the bands of their cards', async () => {
    const world = await open({ path: `${BY_PERSON}&lanes=${DONE},${DOING}`, items: ITEMS });
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    await person().click(
      must(world.main().querySelector<HTMLElement>('[data-hidden-lanes] button')),
    );
    await person().click(await world.view.findByRole('menuitem', { name: 'Show all columns' }));
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Ayşe Yılmaz', 'Nobody']);
    await leave(world);
  });

  test('Hide column in a column’s menu takes it from every band, and the band only its cards held goes', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(within(world.main()).getByRole('button', { name: 'More for Done' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Hide column' }));
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    expect(world.main().querySelector(`[data-board-cell="${DONE}"]`)).toBeNull();
    await leave(world);
  });

  test('a move under another item taken back opens the band the card stands in, folded since', async () => {
    const flat = { ...PROJECT, types: PROJECT.types.filter((type) => type.id === TASK) };
    const world = await open({ path: BY_PERSON, items: ITEMS, project: flat });
    fireEvent.contextMenu(card(world, 4));
    await person().click(await world.view.findByRole('menuitem', { name: 'Move under…' }));
    const places = await world.view.findByRole('listbox', { name: 'Move under…' });
    await person().click(within(places).getByRole('option', { name: 'Raf montajı' }));
    await settle();
    await person().click(head(world, 'Dogancan'));
    expect(cardsIn(band(world, 'Dogancan'))).toEqual([]);
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(cardsIn(band(world, 'Dogancan'))).toContain(id(4));
    await leave(world);
  });

  test('scrolled far down before any card had the focus, Tab still finds a card to stop at', async () => {
    const many = Array.from({ length: 200 }, (_none, at) =>
      item(at + 1, { title: `Vana ${String(at + 1)}` }),
    );
    const world = await open({ path: BY_PERSON, items: many });
    const board = must(world.main().querySelector<HTMLElement>('[data-board-row]')?.parentElement);
    act(() => {
      board.scrollTop = 12_000;
      board.dispatchEvent(new Event('scroll'));
    });
    await settle();
    expect(world.main().querySelector(`[data-item-id="${id(2)}"]`)).toBeNull();
    expect(
      world.main().querySelectorAll('[data-board-row] [data-item-id][tabindex="0"]'),
    ).toHaveLength(1);
    await leave(world);
  });

  test('the head with the focus going with its last card, moved by someone else, hands it to the next head, the last one to the one before', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    const given = (from: number[], to: string | null): Promise<void> =>
      world.elsewhere((items) =>
        items.map((each) =>
          from.some((n) => id(n) === each.id) ? { ...each, assigneeId: to } : each,
        ),
      );
    act(() => {
      head(world, 'Ayşe Yılmaz').focus();
    });
    await given([3], IDS.me);
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    expectFocusOn(head(world, 'Nobody'));
    await given([2, 5], IDS.me);
    await settle();
    expect(names(world)).toEqual(['Dogancan']);
    expectFocusOn(head(world, 'Dogancan'));
    await leave(world);
  });

  test('a band going away takes no focus that is elsewhere', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    act(() => {
      head(world, 'Ayşe Yılmaz').focus();
    });
    const group = within(world.main()).getByRole('button', { name: /^Group/ });
    act(() => {
      group.focus();
    });
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(3) ? { ...each, assigneeId: IDS.me } : each)),
    );
    await settle();
    expect(names(world)).toEqual(['Dogancan', 'Nobody']);
    expectFocusOn(group);
    await leave(world);
  });

  test('a view by a field a Board makes no columns of, cut by status, opens without bands, says it keeps more and is not saved over', async () => {
    const legal: ProjectField = { id: id(970), name: 'Hukuk onayı', kind: 'checkbox' };
    const saved = id(990);
    const views: ProjectViewsReceived = {
      views: [
        {
          id: saved,
          projectId: PROJECT_ID,
          position: 0,
          name: 'Onaylar',
          kind: 'board',
          visibility: 'personal',
          createdBy: IDS.me,
          createdAt: '2026-12-01T09:00:00.000Z',
          updatedAt: '2026-12-01T09:00:00.000Z',
          definition: { v: 1, group: `f:${legal.id}`, subgroup: 'status' },
        },
      ],
      defaults: { project: null, mine: null },
    };
    const world = await open({
      path: `?view=${saved}&sort=due`,
      items: ITEMS,
      over: {
        projectViews: () => Promise.resolve(views),
        projectSnapshot: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            items: ITEMS,
            links: [],
            linkedItems: [],
            fields: [legal],
          }),
      },
    });
    expect(names(world)).toEqual([]);
    const main = within(world.main());
    expect(main.getByRole('button', { name: /^Group/ }).textContent).not.toContain('+1');
    expect(world.main().textContent).toContain('This view uses options this version can’t show.');
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    expect(main.getAllByRole('button', { name: 'Save as new view…' }).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('Fold every group in the Group menu folds each band, and Open every group opens them', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    const choose = async (name: string): Promise<void> => {
      await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
      await person().click(await world.view.findByRole('menuitem', { name }));
      await settle();
    };
    await choose('Fold every group');
    expect(cardsIn(world.main())).toEqual([]);
    await choose('Open every group');
    expect(cardsIn(world.main())).toHaveLength(ITEMS.length);
    await leave(world);
  });

  test('the item panel’s Next goes down a band’s columns and on into the next band’s; closed, the focus is on that card', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(card(world, 4));
    await settle();
    await person().click(await world.view.findByRole('button', { name: 'Next item' }));
    await settle();
    expect(world.here()).toContain(id(3));
    await closePanel(world);
    await waitFor(() => {
      expectFocusOn(card(world, 3));
    });
    await leave(world);
  });

  test('the panel closed on an item whose band was folded meanwhile leaves the focus on that band’s head', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(card(world, 4));
    await settle();
    fireEvent.click(head(world, 'Dogancan'));
    await settle();
    await closePanel(world);
    await waitFor(() => {
      expectFocusOn(head(world, 'Dogancan'));
    });
    await leave(world);
  });
});

/** The bands one under another, 300 tall, and their three columns 300 wide side by side. */
const layOut = (world: World): void => {
  const place = (element: Element, box: DOMRect): void => {
    Object.defineProperty(element, 'getBoundingClientRect', {
      configurable: true,
      value: () => box,
    });
  };
  world
    .main()
    .querySelectorAll('section[data-board-column]')
    .forEach((column, at) => {
      place(column, new DOMRect(at * 300, 0, 280, 40));
    });
  bands(world).forEach((each, at) => {
    place(each, new DOMRect(0, 40 + at * 300, 900, 300));
  });
};
const move = (type: 'pointermove' | 'pointerup', x: number, y: number): void => {
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));
  });
};
const lift = async (world: World): Promise<void> => {
  layOut(world);
  fireEvent.pointerDown(card(world, 1), {
    button: 0,
    pointerType: 'mouse',
    clientX: 40,
    clientY: 100,
  });
  move('pointermove', 60, 110);
  await settle();
};

describe('a card carried on a Board of bands', () => {
  test('past its own band it says that it stays there, its place is shown there, and the drop changes the column alone', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world);
    expect(document.querySelector('[data-stays-in]')).toBeNull();
    move('pointermove', 340, 700);
    await settle();
    expect(document.querySelector('[data-stays-in]')?.textContent).toBe('Stays in Dogancan');
    expect(world.main().querySelectorAll('[data-board-landing]')).toHaveLength(1);
    expect(cell(world, 'Dogancan', DOING).querySelector('[data-board-landing]')).not.toBeNull();
    move('pointerup', 340, 700);
    await settle();
    expect(world.updated.map(({ itemId, request }) => [itemId, request])).toEqual([
      [id(1), expect.objectContaining({ status: DOING }) as never],
    ]);
    expect(world.updated[0]?.request).not.toHaveProperty('assigneeId');
    expect(cardsIn(cell(world, 'Dogancan', DOING))).toContain(id(1));
    await leave(world);
  });

  test('let go in its own column over another band, it writes nothing and stays', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world);
    move('pointermove', 40, 700);
    await settle();
    expect(document.querySelector('[data-stays-in]')?.textContent).toBe('Stays in Dogancan');
    move('pointerup', 40, 700);
    await settle();
    expect(world.updated).toEqual([]);
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    await leave(world);
  });
});
