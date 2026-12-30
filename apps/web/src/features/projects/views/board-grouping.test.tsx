/**
 * The Board as a view type of its own (views gap V1–V2): its toolbar has Group (columns by status or by person) and Sort, both
 * kept in the view's address and in a saved Board view's definition, so a Board view opens as it was saved.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ProjectViewsReceived, SavedViewReceived } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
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

const columnNames = (world: World): string[] =>
  [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')].map(
    (column) => column.getAttribute('aria-label') ?? '',
  );
const toolbarButton = (world: World, name: RegExp): HTMLElement =>
  within(world.main()).getByRole('button', { name });
const choose = async (world: World, button: RegExp, choice: string): Promise<void> => {
  await person().click(toolbarButton(world, button));
  const menu = await world.view.findByRole('menu');
  await person().click(within(menu).getByRole('menuitemradio', { name: choice }));
  await settle();
};
const boardView = (definition: SavedViewReceived['definition']): SavedViewReceived => ({
  id: id(520),
  projectId: PROJECT_ID,
  name: 'Kim ne yapıyor',
  kind: 'board',
  visibility: 'personal',
  definition,
  createdBy: IDS.me,
  position: 0,
  createdAt: '2026-12-04T10:00:00.000Z',
  updatedAt: '2026-12-04T10:00:00.000Z',
});
const answer = (views: readonly SavedViewReceived[]): ProjectViewsReceived => ({
  views: [...views],
  defaults: { project: null, mine: null },
});

/**
 * Carries a card by the pointer from one column to another: each column side by side, 300 wide, its cards from the top of it, as
 * the board measures them; one event a turn, each read by the board as the last one left it.
 */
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

describe('the Board’s Group and Sort (views gap V1)', () => {
  test('Group offers Status and Assignee; Assignee draws a column per person with work, oneself first, nobody last', async () => {
    // Item 7 is someone's no longer in the workspace.
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: id(990) })];
    const world = await open({ path: '?view=board', items });
    expect(columnNames(world)).toEqual(['To do, 3 items', 'In progress, 1 item', 'Done, 1 item']);
    await choose(world, /^Group/, 'Assignee');
    expect(world.here()).toContain('group=assignee');
    // Someone no longer in the workspace is named as such, never folded into nobody's.
    expect(columnNames(world)).toEqual([
      'Dogancan, 1 item',
      'Ayşe Yılmaz, 1 item',
      'Former member, 1 item',
      'Nobody, 2 items',
    ]);
    // Work cannot be given to someone no longer in the workspace: their column offers no Add.
    const former = [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')][2];
    const labels = [...must(former).querySelectorAll('button')].map((button) =>
      button.getAttribute('aria-label'),
    );
    expect(labels).toContain('More for Former member');
    expect(labels.some((label) => label?.startsWith('Add') === true)).toBe(false);
    expect(within(must(former)).queryByText('Add item')).toBeNull();
    await choose(world, /^Group/, 'Status');
    expect(world.here()).not.toContain('group=');
    await leave(world);
  });

  test('by person, a column is grey and its menu changes no status: no Rename, no Colour (D-392, D-418)', async () => {
    const world = await open({ path: '?view=board&group=assignee' });
    const first = must(world.main().querySelector<HTMLElement>('section[data-board-column]'));
    expect(must(first.querySelector('[data-column-pill]')).className.split(' ')).toContain(
      'bg-pill-neutral-bg',
    );
    await person().click(must(first.querySelector<HTMLElement>('[data-column-menu]')));
    const menu = await world.view.findByRole('menu');
    const items = within(menu)
      .getAllByRole('menuitem')
      .map((each) => each.textContent);
    expect(items).toContain('Collapse column');
    expect(items).not.toContain('Rename column');
    expect(items).not.toContain('Colour');
    await leave(world);
  });

  test('Sort is on the Board too, and writes the address', async () => {
    const world = await open({ path: '?view=board' });
    await choose(world, /^Sort/, 'Due');
    expect(world.here()).toContain('sort=due');
    await leave(world);
  });

  test('a Board view saved by person and by due date opens so, unmodified; changing its grouping marks it modified', async () => {
    const saved = boardView({ v: 1, group: 'assignee', sort: 'due' });
    const world = await open({
      path: `?view=${saved.id}`,
      over: { projectViews: () => Promise.resolve(answer([saved])) },
    });
    expect(columnNames(world)[0]).toBe('Dogancan, 1 item');
    expect(within(world.main()).queryByText('Modified')).toBeNull();
    await choose(world, /^Group/, 'Status');
    expect(world.here()).toContain('group=');
    expect(within(world.main()).getAllByText('Modified').length).toBeGreaterThan(0);
    await leave(world);
  });

  test('a Board view that keeps a List’s stage grouping opens with its columns by status', async () => {
    const saved = boardView({ v: 1, group: 'stage' });
    const world = await open({
      path: `?view=${saved.id}`,
      over: { projectViews: () => Promise.resolve(answer([saved])) },
    });
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await leave(world);
  });

  test('by assignee, Card options offers colouring the cards by status, which the status columns already say; and the drag hint is said there', async () => {
    const world = await open({ path: '?view=board' });
    const options = async (): Promise<HTMLElement> => {
      await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
      return await world.view.findByRole('menu');
    };
    let menu = await options();
    expect(within(menu).queryByRole('menuitemradio', { name: 'Status' })).toBeNull();
    expect(within(menu).getByText('Drag a card, or use its menu')).toBeDefined();
    await person().keyboard('{Escape}');
    await choose(world, /^Group/, 'Assignee');
    menu = await options();
    expect(within(menu).getByRole('menuitemradio', { name: 'Status' })).toBeDefined();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('a card carried to another person’s column is assigned to them', async () => {
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: null })];
    const world = await open({ path: '?view=board&group=assignee', items });
    // Columns: Dogancan, Ayşe Yılmaz, Nobody.
    await carry(world, /Boya/, 2, 0);
    expect(world.updated).toMatchObject([{ itemId: id(7), request: { assigneeId: IDS.me } }]);
    // Said once the server took it, with Undo, which gives it back to nobody.
    const said = await world.view.findByText(/^Assigned IZM-7 to Dogancan$/);
    expect(said).toBeDefined();
    await person().click(must(world.view.getAllByRole('button', { name: 'Undo' })[0]));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(7), request: { assigneeId: null } });
    await leave(world);
  });

  test('by person, Assign to me from a card’s quick actions moves it to one’s own column, the focus with it (D-394)', async () => {
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: null })];
    const world = await open({ path: '?view=board&group=assignee', items });
    const card = within(world.main()).getByRole('listitem', { name: /^IZM-7 Boya,/ });
    act(() => {
      card.focus();
    });
    await person().click(within(card).getByRole('button', { name: 'Assign to me' }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(7), request: { assigneeId: IDS.me } }]);
    const [mine] = [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')];
    const moved = within(must(mine)).getByRole('listitem', { name: /^IZM-7 Boya,/ });
    expect(document.activeElement === moved).toBe(true);
    await leave(world);
  });

  test('a card dropped on a former member’s column is not sent and stays where it was', async () => {
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: null })];
    const former = item(8, { title: 'Eski iş', assigneeId: id(990) });
    const world = await open({ path: '?view=board&group=assignee', items: [...items, former] });
    // Columns: Dogancan, Ayşe Yılmaz, Former member, Nobody.
    await carry(world, /Boya/, 3, 2);
    expect(world.updated).toEqual([]);
    expect(columnNames(world)).toContain('Nobody, 3 items');
    await leave(world);
  });

  test('a card taken from a former member offers no Undo, which could not give it back, and says why', async () => {
    const former = item(8, { title: 'Eski iş', assigneeId: id(990) });
    const world = await open({ path: '?view=board&group=assignee', items: [...ITEMS, former] });
    // Columns: Dogancan, Ayşe Yılmaz, Former member, Nobody.
    await carry(world, /Eski iş/, 2, 0);
    expect(world.updated).toMatchObject([{ itemId: id(8), request: { assigneeId: IDS.me } }]);
    await world.view.findByText(/^Assigned IZM-8 to Dogancan$/);
    expect(world.view.getByText('It can’t go back to a former member.')).toBeDefined();
    expect(world.view.queryAllByRole('button', { name: 'Undo' })).toHaveLength(0);
    await leave(world);
  });

  test('an assignment the server refuses is said with its reason, and the card goes back to its column', async () => {
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: null })];
    const world = await open({
      path: '?view=board&group=assignee',
      items,
      refuse: (itemId) => itemId === id(7),
    });
    await carry(world, /Boya/, 2, 0);
    expect(world.updated).toMatchObject([{ itemId: id(7), request: { assigneeId: IDS.me } }]);
    expect((await world.view.findAllByText(/That was refused/)).length).toBeGreaterThan(0);
    expect(world.view.queryByText(/^Assigned IZM-7/)).toBeNull();
    expect(columnNames(world)).toContain('Nobody, 3 items');
    await leave(world);
  });
});
