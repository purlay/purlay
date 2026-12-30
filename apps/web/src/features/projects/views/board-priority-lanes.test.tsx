/**
 * The Board's columns by priority (#2209): Group offers Priority after Status and Assignee; a column per priority in the List's
 * group order, its glyph and word, No priority last; a card carried to a column takes its priority through the screen's one
 * change, said with Undo; many carried together, one toast. The priority is not repeated on the cards, a column's Add makes an
 * item of its priority, hidden columns work by the priority's key, and a saved view keeps all of it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { SavedViewReceived, UpdateSavedViewRequest } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DONE,
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const BY_PRIORITY = '?view=board&group=priority';
const PRIORITY_COLUMNS = [
  'Urgent, 0 items',
  'High, 1 item',
  'Medium, 0 items',
  'Low, 0 items',
  'No priority, 3 items',
];

const columnNames = (world: World): string[] =>
  [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')].map(
    (column) => column.getAttribute('aria-label') ?? '',
  );
const columnOf = (world: World, at: number): HTMLElement =>
  must([...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')][at]);
const titlesIn = (column: HTMLElement): string[] =>
  within(column)
    .queryAllByRole('listitem')
    .map((card) => card.getAttribute('aria-label')?.split(', ')[0] ?? '');
const prioritiesSent = (world: World): [string, string | undefined][] =>
  world.updated.map((each) => [each.itemId, each.request.priority]);
const lanesParam = (world: World): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get('lanes');

/** Lets a run of many settle: its batch, its answers, its toast. */
const runSettles = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await settle();
};

/** Carries a card by the pointer from one column to another, each 300 wide side by side (`board-field-lanes.test.tsx`). */
const carry = async (world: World, card: RegExp, from: number, to: number): Promise<void> => {
  const sections = [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')];
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect');
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement): DOMRect {
      const column = sections.findIndex((section) => section.contains(this));
      return new DOMRect(column === -1 ? 0 : column * 300, 0, column === -1 ? 0 : 280, 40);
    },
  });
  try {
    const pressed = within(world.main()).getByRole('listitem', { name: card });
    fireEvent.pointerDown(pressed, {
      button: 0,
      pointerType: 'mouse',
      clientX: from * 300 + 40,
      clientY: 20,
    });
    for (const [type, x] of [
      ['pointermove', from * 300],
      ['pointermove', to * 300 + 40],
      ['pointerup', to * 300 + 40],
    ] as const)
      act(() => {
        window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 30 }));
      });
    await settle();
  } finally {
    if (measured === undefined)
      Reflect.deleteProperty(HTMLElement.prototype, 'getBoundingClientRect');
    else Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', measured);
  }
};

/** Chooses cards with ⌘ and a click, by their titles, in the column they stand in. */
const choose = async (world: World, column: number, titles: readonly string[]): Promise<void> => {
  for (const title of titles)
    fireEvent.click(
      within(columnOf(world, column)).getByRole('listitem', { name: new RegExp(title) }),
      { metaKey: true },
    );
  await settle();
};

describe('Group by priority', () => {
  test('offered after Status and Assignee; chosen, it is the address’s grouping and the button says it', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Priority' }));
    await settle();
    expect(world.here()).toContain('group=priority');
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toContain(
      'Priority',
    );
    expect(columnNames(world)).toEqual(PRIORITY_COLUMNS);
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const again = await world.view.findByRole('menu');
    expect(
      within(again)
        .getAllByRole('menuitemradio')
        .filter((choice) => choice.getAttribute('aria-checked') === 'true')
        .map((choice) => choice.textContent),
    ).toEqual(['Priority']);
    await person().click(within(again).getByRole('menuitemradio', { name: 'Status' }));
    await settle();
    expect(world.here()).not.toContain('group=');
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await leave(world);
  });

  test('a column per priority, most pressing first, No priority last; each head in its priority’s look', async () => {
    const world = await open({ path: BY_PRIORITY });
    expect(columnNames(world)).toEqual(PRIORITY_COLUMNS);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-3 Kira sözleşmesi']);
    const pill = (at: number): HTMLElement =>
      must(columnOf(world, at).querySelector<HTMLElement>('[data-column-pill]'));
    // Urgent the solid red pill with its "!", High its bars; No priority the grey pill with no mark.
    expect(pill(0).className).toContain('bg-solid-red-bg');
    expect(pill(0).textContent).toContain('!');
    expect(pill(1).querySelectorAll('span[aria-hidden] > i')).toHaveLength(3);
    expect(pill(4).textContent).toBe('No priority3');
    await leave(world);
  });

  test('a card does not repeat its column’s priority, and Card options offers no priority colour', async () => {
    const world = await open({ path: BY_PRIORITY });
    const kira = within(columnOf(world, 1)).getByRole('listitem', { name: /Kira sözleşmesi/ });
    expect(kira.textContent).not.toContain('High');
    await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
    const menu = await world.view.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .slice(3)
        .map((choice) => choice.textContent),
    ).toEqual(['None', 'Status']);
    await leave(world);
    // By status the same card shows it.
    const byStatus = await open({ path: '?view=board' });
    const card = within(byStatus.main()).getByRole('listitem', { name: /Kira sözleşmesi/ });
    expect(card.textContent).toContain('High');
    await leave(byStatus);
  });

  test('a column’s Add makes an item of its priority; No priority’s makes one with none', async () => {
    const world = await open({ path: BY_PRIORITY });
    await person().click(
      within(world.main()).getByRole('button', { name: 'Add an item to Urgent' }),
    );
    await person().keyboard('Çatı onarımı{Enter}{Escape}');
    await settle();
    await person().click(
      within(world.main()).getByRole('button', { name: 'Add an item to No priority' }),
    );
    await person().keyboard('Boya{Enter}{Escape}');
    await settle();
    expect(world.created.map((made) => [made.title, made.priority])).toEqual([
      ['Çatı onarımı', 'urgent'],
      ['Boya', undefined],
    ]);
    await leave(world);
  });
});

describe('a card moved between the priorities’ columns by a digit or its menu', () => {
  test('a digit gives it the priority at that place, not a status, the focus with it; its menu says the same', async () => {
    const world = await open({ path: BY_PRIORITY });
    act(() => {
      within(columnOf(world, 1))
        .getByRole('listitem', { name: /Kira sözleşmesi/ })
        .focus();
    });
    await person().keyboard('1');
    await settle();
    expect(world.updated.map(({ itemId, request }) => [itemId, request.priority])).toEqual([
      [id(3), 'urgent'],
    ]);
    expect(world.updated[0]?.request.status).toBeUndefined();
    const card = within(columnOf(world, 0)).getByRole('listitem', { name: /Kira sözleşmesi/ });
    expectFocusOn(card);
    await person().click(within(card).getByRole('button', { name: 'More for IZM-3' }));
    const choices = within(await world.view.findByRole('group', { name: 'Move to' })).getAllByRole(
      'menuitemradio',
    );
    // Its own column's has the check in its digit's place; the marks before Urgent and No priority are signs, hidden from a reader.
    expect(choices.map((choice) => choice.textContent)).toEqual([
      '!Urgent',
      'High2',
      'Medium3',
      'Low4',
      '—No priority5',
    ]);
    await leave(world);
  });
});

describe('a card carried between the priorities’ columns', () => {
  test('takes the priority, one request, said with Undo, which puts back the one it had', async () => {
    const world = await open({ path: BY_PRIORITY });
    await carry(world, /Kira sözleşmesi/, 1, 0);
    expect(prioritiesSent(world)).toEqual([[id(3), 'urgent']]);
    expect(titlesIn(columnOf(world, 0))).toEqual(['IZM-3 Kira sözleşmesi']);
    expect(world.view.getAllByText('Priority of IZM-3 set to Urgent').length).toBeGreaterThan(0);
    await person().click(must(world.view.getAllByRole('button', { name: 'Undo' })[0]));
    await settle();
    expect(prioritiesSent(world).at(-1)).toEqual([id(3), 'high']);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-3 Kira sözleşmesi']);
    await leave(world);
  });

  test('Cmd+Z takes back the last move to a column, then the one before it (D-530)', async () => {
    const world = await open({ path: BY_PRIORITY });
    await carry(world, /Raf montajı/, 4, 2);
    await carry(world, /Kira sözleşmesi/, 1, 0);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(prioritiesSent(world).slice(2)).toEqual([[id(3), 'high']]);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(prioritiesSent(world).slice(3)).toEqual([[id(6), 'none']]);
    await leave(world);
  });

  test('dropped back where it was, nothing is sent; to No priority it takes none', async () => {
    const world = await open({ path: BY_PRIORITY });
    await carry(world, /Kira sözleşmesi/, 1, 1);
    expect(world.updated).toEqual([]);
    await carry(world, /Kira sözleşmesi/, 1, 4);
    expect(prioritiesSent(world)).toEqual([[id(3), 'none']]);
    expect(titlesIn(columnOf(world, 4))).toContain('IZM-3 Kira sözleşmesi');
    await leave(world);
  });

  test('Undo after someone changed its priority since takes nothing back', async () => {
    const world = await open({ path: BY_PRIORITY });
    await carry(world, /Kira sözleşmesi/, 1, 0);
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(3) ? { ...each, priority: 'low' } : each)),
    );
    expect(titlesIn(columnOf(world, 3))).toEqual(['IZM-3 Kira sözleşmesi']);
    await person().click(must(world.view.getAllByRole('button', { name: 'Undo' })[0]));
    await settle();
    expect(prioritiesSent(world)).toEqual([[id(3), 'urgent']]);
    await leave(world);
  });

  test('a refused change puts the card back in its column', async () => {
    const world = await open({ path: BY_PRIORITY, refuse: () => true });
    await carry(world, /Kira sözleşmesi/, 1, 0);
    expect(prioritiesSent(world)).toEqual([[id(3), 'urgent']]);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-3 Kira sözleşmesi']);
    expect(titlesIn(columnOf(world, 0))).toEqual([]);
    await leave(world);
  });

  test('changed by someone since: refused as stale, read again and sent again over theirs, as a status drag is', async () => {
    let tries = 0;
    const world = await open({
      path: BY_PRIORITY,
      refuse: () => {
        tries += 1;
        return tries === 1 ? new ApiError(409, 'WORK_ITEM_CHANGED', 'stale') : false;
      },
      over: {
        workItem: () =>
          Promise.resolve(
            recordOf({
              ...must(ITEMS.find((each) => each.id === id(3))),
              updatedAt: '2026-12-01T08:00:00.000Z',
            }),
          ),
      },
    });
    await carry(world, /Kira sözleşmesi/, 1, 0);
    expect(prioritiesSent(world)).toEqual([
      [id(3), 'urgent'],
      [id(3), 'urgent'],
    ]);
    expect(titlesIn(columnOf(world, 0))).toEqual(['IZM-3 Kira sözleşmesi']);
    await leave(world);
  });

  test('cards chosen together go together, said once; one at that priority already is skipped', async () => {
    const world = await open({ path: BY_PRIORITY });
    await choose(world, 1, ['Kira sözleşmesi']);
    await choose(world, 4, ['Tadilat firması seçimi', 'Açılış daveti']);
    await carry(world, /Tadilat firması seçimi/, 4, 1);
    await runSettles();
    expect(prioritiesSent(world).sort()).toEqual([
      [id(4), 'high'],
      [id(5), 'high'],
    ]);
    expect(world.view.getByText('Priority set to High on 2 items')).toBeDefined();
    expect(titlesIn(columnOf(world, 1))).toHaveLength(3);
    await leave(world);
  });

  test('many carried to No priority are said as taken off', async () => {
    const world = await open({
      path: BY_PRIORITY,
      items: ITEMS.map((each) =>
        each.id === id(4) || each.id === id(5) ? { ...each, priority: 'medium' } : each,
      ),
    });
    await choose(world, 2, ['Tadilat firması seçimi', 'Açılış daveti']);
    await carry(world, /Açılış daveti/, 2, 4);
    await runSettles();
    expect(prioritiesSent(world).sort()).toEqual([
      [id(4), 'none'],
      [id(5), 'none'],
    ]);
    expect(world.view.getByText('Priority taken off 2 items')).toBeDefined();
    await leave(world);
  });

  test('of many carried together, one refused goes back and the rest stay moved', async () => {
    const world = await open({ path: BY_PRIORITY, refuse: (itemId) => itemId === id(4) });
    await choose(world, 4, ['Tadilat firması seçimi', 'Açılış daveti']);
    await carry(world, /Tadilat firması seçimi/, 4, 0);
    await runSettles();
    expect(titlesIn(columnOf(world, 0))).toEqual(['IZM-5 Açılış daveti']);
    expect(titlesIn(columnOf(world, 4))).toContain('IZM-4 Tadilat firması seçimi');
    await leave(world);
  });

  test('a guest, who changes nothing in the project, carries no card to another column', async () => {
    const world = await open({ path: BY_PRIORITY, guest: true });
    await carry(world, /Kira sözleşmesi/, 1, 0);
    expect(world.updated).toEqual([]);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-3 Kira sözleşmesi']);
    await leave(world);
  });
});

describe('the priorities’ hidden columns (D-464)', () => {
  test('hidden by the priority’s key; a hide writes the keys of priorities alone, a status’s pruned', async () => {
    const world = await open({ path: `${BY_PRIORITY}&lanes=${DONE},urgent` });
    expect(columnNames(world)).toEqual(PRIORITY_COLUMNS.slice(1));
    await person().click(within(world.main()).getByRole('button', { name: 'More for Low' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Hide column' }));
    await settle();
    expect(lanesParam(world)?.split(',')).toEqual(['low', 'urgent']);
    expect(columnNames(world)).toEqual(['High, 1 item', 'Medium, 0 items', 'No priority, 3 items']);
    await leave(world);
  });

  test('the Group button counts the priorities hidden, not a status’s key left from before (#2210)', async () => {
    const world = await open({ path: `${BY_PRIORITY}&lanes=${DONE},urgent,low` });
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toBe(
      'GroupPriority· 2 hidden',
    );
    await leave(world);
  });

  test('empty ones hidden leave the priorities with cards', async () => {
    const world = await open({ path: `${BY_PRIORITY}&empty=hidden` });
    expect(columnNames(world)).toEqual(['High, 1 item', 'No priority, 3 items']);
    await leave(world);
  });
});

describe('a saved Board view by priority', () => {
  const saved: SavedViewReceived = {
    id: id(520),
    projectId: PROJECT_ID,
    name: 'Aciller',
    kind: 'board',
    visibility: 'personal',
    definition: { v: 1, group: 'priority', lanes: { hidden: ['low'] } },
    createdBy: IDS.me,
    position: 0,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
  };

  test('opens by priority with its hidden columns, unmodified; a column hidden is saved over it by its key', async () => {
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${saved.id}`,
      over: {
        projectViews: () =>
          Promise.resolve({ views: [saved], defaults: { project: null, mine: null } }),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return Promise.resolve({ ...saved, definition: input.definition ?? saved.definition });
        },
      },
    });
    expect(columnNames(world)).toEqual([
      'Urgent, 0 items',
      'High, 1 item',
      'Medium, 0 items',
      'No priority, 3 items',
    ]);
    const main = within(world.main());
    expect(main.queryByText('Modified')).toBeNull();
    await person().click(main.getByRole('button', { name: 'More for Medium' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Hide column' }));
    await settle();
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    expect(saves.map((save) => save.definition)).toEqual([
      { v: 1, group: 'priority', lanes: { hidden: ['low', 'medium'] } },
    ]);
    await leave(world);
  });
});
