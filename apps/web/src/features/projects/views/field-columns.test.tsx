/**
 * A project's own field is a column like the List's own (D-457, #2273): its head sorts, opens the one column menu, moves by a
 * drag, by the menu and by Alt+← →, takes a width and hides; the view keeps it and opens again as it was; whoever may not manage
 * the project's fields shapes the view alike and is offered no edit and no delete; and a field somebody else deletes takes its
 * drag or its open menu with it, the others staying where they stand.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const SEGMENT: ProjectField = {
  id: id(950),
  name: 'Müşteri',
  kind: 'select',
  options: [
    { id: id(951), name: 'Kuzey Yapı', tone: 'blue' },
    { id: id(952), name: 'Işık Gıda', tone: 'green' },
  ],
};
const BUDGET: ProjectField = {
  id: id(960),
  name: 'Bütçe',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 0 },
};
const TAGS: ProjectField = {
  id: id(970),
  name: 'Bölgeler',
  kind: 'multi_select',
  options: ['Karadeniz kıyısı', 'İç Anadolu', 'Ege'].map((name, at) => ({
    id: id(971 + at),
    name,
    tone: 'neutral' as const,
  })),
};
const FIELDS = [SEGMENT, BUDGET, TAGS];
const [CLIENT, MONEY, AREAS] = [`f:${SEGMENT.id}`, `f:${BUDGET.id}`, `f:${TAGS.id}`];
const ROW = 'Raf montajı';
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.title === ROW ? { ...each, values: { '0': 1, '1': 64_000, '2': [0, 1, 2] } } : each,
);

/** A server whose fields the test changes under the screen. */
const serving = (): { readonly over: Partial<Api>; fields: readonly ProjectField[] } => {
  const server = {
    fields: FIELDS as readonly ProjectField[],
    over: {
      projectSnapshot: (): Promise<ProjectSnapshot> =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: [...HELD],
          links: [],
          linkedItems: [],
          fields: [...server.fields],
        }),
    },
  };
  return server;
};

const grid = (world: World): HTMLElement => within(world.main()).getByRole('treegrid');
const headAt = (world: World, key: string): HTMLElement =>
  must(grid(world).querySelector<HTMLElement>(`[data-head-col="${key}"]`));
const headKeys = (world: World): readonly string[] =>
  [...grid(world).querySelectorAll<HTMLElement>('[data-head-col]')].map(
    (each) => each.dataset['headCol'] ?? '',
  );
/** The columns a row draws a cell for, in the order it draws them. */
const cellKeys = (world: World): readonly string[] =>
  [...rowOf(world, ROW).querySelectorAll<HTMLElement>('[data-cell]')].map(
    (each) => each.dataset['cell'] ?? '',
  );
const param = (world: World, name: string): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get(name);
const said = (world: World, words: string): boolean =>
  world.view.queryAllByText(words).some((each) => each.closest('[role="status"]') !== null);
const press = async (key: string, init: Partial<KeyboardEventInit> = {}): Promise<void> => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
  await settle();
};
const openMenu = async (world: World, key: string, name: string): Promise<HTMLElement> => {
  headAt(world, key).focus();
  await press('F10', { shiftKey: true });
  return world.view.getByRole('menu', { name: `${name} column` });
};
const words = (menu: HTMLElement): readonly string[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((each) => each.querySelector('.truncate')?.textContent ?? '');
const choose = async (world: World, key: string, name: string, item: string): Promise<void> => {
  const menu = await openMenu(world, key, name);
  await person().click(within(menu).getByRole('menuitem', { name: item }));
  await settle();
};
const STANDARD = ['title', 'status', 'assignee', 'due', 'priority', 'estimate'];

describe('a field’s head', () => {
  test('opens the one column menu, a field’s own entries at its foot, and gives the focus back to the head', async () => {
    const world = await open({ over: serving().over });
    const menu = await openMenu(world, CLIENT, 'Müşteri');
    expect(words(menu)).toEqual([
      'Sort ascending',
      'Sort descending',
      'Filter…',
      'Group by this field',
      'Move left',
      'Move right',
      'Hide column',
      'Width',
      'Edit field…',
      'Delete field…',
    ]);
    await expectNoAxeViolations(menu);
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(headAt(world, CLIENT));
    // An amount stands in no group: its menu has no grouping.
    expect(words(await openMenu(world, MONEY, 'Bütçe'))).not.toContain('Group by this field');
    await leave(world);
  });

  test('sorts by a click, Shift joining the chain, as any head does', async () => {
    const world = await open({ over: serving().over });
    fireEvent.click(headAt(world, MONEY));
    await settle();
    expect(param(world, 'sort')).toBe(MONEY);
    expect(headAt(world, MONEY).getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(headAt(world, 'due'), { shiftKey: true });
    await settle();
    expect(param(world, 'sort')).toBe(`${MONEY}.asc,due.asc`);
    await leave(world);
  });

  test('groups the List by its field from the menu, which then says it is', async () => {
    const world = await open({ over: serving().over });
    await choose(world, CLIENT, 'Müşteri', 'Group by this field');
    expect(param(world, 'group')).toBe(CLIENT);
    const menu = await openMenu(world, CLIENT, 'Müşteri');
    const off = within(menu).getByRole('menuitem', { name: 'Group by this field' });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    await leave(world);
  });

  test('Edit field… opens its dialog, and closing it gives the focus back to the head', async () => {
    const world = await open({ over: serving().over });
    await choose(world, MONEY, 'Bütçe', 'Edit field…');
    const dialog = await world.view.findByRole('dialog', { name: 'Edit field' });
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await settle();
    expectFocusOn(headAt(world, MONEY));
    await choose(world, MONEY, 'Bütçe', 'Delete field…');
    const confirm = await world.view.findByRole('dialog', { name: 'Delete “Bütçe”?' });
    await person().click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await settle();
    expectFocusOn(headAt(world, MONEY));
    await leave(world);
  });

  test('of whoever may not manage the fields: every shaping of the view, no edit and no delete', async () => {
    const world = await open({
      over: serving().over,
      role: 'member',
    });
    const menu = await openMenu(world, CLIENT, 'Müşteri');
    expect(words(menu)).toEqual([
      'Sort ascending',
      'Sort descending',
      'Filter…',
      'Group by this field',
      'Move left',
      'Move right',
      'Hide column',
      'Width',
    ]);
    await person().click(within(menu).getByRole('menuitem', { name: 'Move left' }));
    await settle();
    expect(headKeys(world).indexOf(CLIENT)).toBe(STANDARD.indexOf('estimate'));
    await leave(world);
  });
});

describe('a field moved', () => {
  test('by Alt+← and Alt+→ goes a place at a time, its new place said, the focus kept, its cells and its place in the address with it', async () => {
    const world = await open({ over: serving().over });
    expect(headKeys(world)).toEqual([...STANDARD, CLIENT, MONEY, AREAS]);
    headAt(world, CLIENT).focus();
    await press('ArrowLeft', { altKey: true });
    await press('ArrowLeft', { altKey: true });
    const moved = ['title', 'status', 'assignee', 'due', CLIENT, 'priority', 'estimate'];
    expect(headKeys(world)).toEqual([...moved, MONEY, AREAS]);
    expect(cellKeys(world)).toEqual([...moved, MONEY, AREAS]);
    expect(said(world, 'Müşteri moved to place 5')).toBe(true);
    expectFocusOn(headAt(world, CLIENT));
    // The grid's one tab stop went with it.
    expect(grid(world).querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(headAt(world, CLIENT).tabIndex).toBe(0);
    expect(param(world, 'cols')).toBe(`status,assignee,due,${CLIENT},priority,estimate`);
    // Every cell and head names the place it is drawn at.
    const place = headAt(world, CLIENT).getAttribute('aria-colindex');
    expect(
      rowOf(world, ROW).querySelector(`[data-cell="${CLIENT}"]`)?.getAttribute('aria-colindex'),
    ).toBe(place);
    // Moved back, the view says nothing of it.
    await press('ArrowRight', { altKey: true });
    await press('ArrowRight', { altKey: true });
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });

  test('at either end, and Item, stay and say why; the page’s own Back never hears the keys', async () => {
    const world = await open({ over: serving().over });
    headAt(world, AREAS).focus();
    await press('ArrowRight', { altKey: true });
    expect(said(world, 'The last column already')).toBe(true);
    headAt(world, 'status').focus();
    await press('ArrowLeft', { altKey: true });
    expect(said(world, 'First after Item already')).toBe(true);
    headAt(world, 'title').focus();
    expect(fireEvent.keyDown(headAt(world, 'title'), { key: 'ArrowLeft', altKey: true })).toBe(
      false,
    );
    await settle();
    expect(said(world, 'Item is always shown first')).toBe(true);
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });

  test('by the menu, hidden and shown again, stands where it was put', async () => {
    const world = await open({ over: serving().over });
    await choose(world, MONEY, 'Bütçe', 'Move left');
    await choose(world, MONEY, 'Bütçe', 'Move left');
    expect(headKeys(world).slice(4, 7)).toEqual(['priority', MONEY, 'estimate']);
    await choose(world, MONEY, 'Bütçe', 'Hide column');
    expect(headKeys(world)).toEqual([...STANDARD, CLIENT, AREAS]);
    expect(said(world, 'Bütçe hidden')).toBe(true);
    expectFocusOn(headAt(world, 'estimate'));
    // Fields counts each column once, wherever it stands.
    const button = within(world.main()).getByRole('button', { name: 'Fields 7 of 13 shown' });
    await person().click(button);
    const dialog = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    await person().click(within(dialog).getByRole('checkbox', { name: 'Bütçe' }));
    await settle();
    expect(headKeys(world).slice(4, 7)).toEqual(['priority', MONEY, 'estimate']);
    await leave(world);
  });
});

describe('a field’s width', () => {
  test('is set from the menu a press at a time and put back, said, and its choices follow it', async () => {
    const world = await open({ over: serving().over });
    const cell = (): string =>
      rowOf(world, ROW).querySelector(`[data-cell="${AREAS}"]`)?.textContent ?? '';
    expect(cell()).toContain('Karadeniz kıyısı');
    expect(cell()).toContain('+2');
    const menu = await openMenu(world, AREAS, 'Bölgeler');
    await person().click(within(menu).getByRole('menuitem', { name: 'Width' }));
    const wider = await world.view.findByRole('menuitem', { name: 'Wider' });
    for (let at = 0; at < 3; at += 1) {
      await person().click(wider);
      await settle();
    }
    expect(param(world, 'w')).toBe(`${AREAS}.280`);
    expect(said(world, 'Bölgeler is 280px wide')).toBe(true);
    expect(cell()).toContain('İç Anadolu');
    expect(cell()).toContain('+1');
    await person().click(world.view.getByRole('menuitem', { name: 'Reset width' }));
    await settle();
    expect(param(world, 'w')).toBeNull();
    expect(said(world, 'Bölgeler back to 184px')).toBe(true);
    await leave(world);
  });

  test('follows a grip on the frame alone, no row drawn, and is the view’s once let go', async () => {
    let commits = 0;
    const world = await open({
      over: serving().over,
      onCommit: () => {
        commits += 1;
      },
    });
    const frame = must(world.main().querySelector<HTMLElement>('[data-list-frame]'));
    commits = 0;
    fireEvent.pointerDown(must(headAt(world, CLIENT).querySelector('[data-grip]')), {
      button: 0,
      clientX: 700,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 760, pointerId: 1 });
    await settle();
    expect(commits).toBe(0);
    expect(frame.style.getPropertyValue('--cols')).toContain('192px');
    fireEvent.pointerUp(window, { clientX: 760, pointerId: 1 });
    await settle();
    expect(param(world, 'w')).toBe(`${CLIENT}.192`);
    await leave(world);
  });
});

describe('an address that places fields', () => {
  test('opens as it says, a field the project no longer has passed over', async () => {
    const world = await open({
      over: serving().over,
      path: `?${new URLSearchParams({
        cols: `status,${MONEY},f:${id(999)},assignee`,
        w: `${MONEY}.160,f:${id(999)}.200`,
      }).toString()}`,
    });
    expect(headKeys(world)).toEqual(['title', 'status', MONEY, 'assignee', CLIENT, AREAS]);
    const frame = must(world.main().querySelector<HTMLElement>('[data-list-frame]'));
    expect(frame.style.getPropertyValue('--cols')).toContain('128px 160px 148px');
    await leave(world);
  });
});

describe('a field somebody else deletes', () => {
  /** Lays the heads out side by side, 100 px each from 0, as a desk's frame would. */
  const layOut = (world: World): void => {
    for (const [at, each] of [
      ...grid(world).querySelectorAll<HTMLElement>('[data-head-col]'),
    ].entries())
      each.getBoundingClientRect = (): DOMRect => new DOMRect(at * 100, 0, 100, 36);
  };
  const without = async (
    world: World,
    server: { fields: readonly ProjectField[] },
    gone: ProjectField,
  ): Promise<void> => {
    server.fields = server.fields.filter((field) => field !== gone);
    await world.elsewhere((items) => items);
    await settle();
  };
  const take = (world: World, key: string, from: number, to: number): void => {
    fireEvent.pointerDown(headAt(world, key), {
      button: 0,
      clientX: from,
      clientY: 10,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: to, clientY: 10, pointerId: 1 });
  };

  test('while its head is carried: it is let go with nothing moved and nothing said', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    layOut(world);
    take(world, CLIENT, 650, 230);
    await settle();
    expect(headAt(world, 'assignee').querySelector('.bg-focus-ring')).not.toBeNull();
    await without(world, server, SEGMENT);
    expect(headKeys(world)).toEqual([...STANDARD, MONEY, AREAS]);
    expect(grid(world).querySelector('.bg-focus-ring')).toBeNull();
    fireEvent.pointerUp(window, { clientX: 230, clientY: 10, pointerId: 1 });
    await settle();
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });

  test('while another’s head is carried: that one lands where the pointer is among those left', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    layOut(world);
    take(world, AREAS, 850, 610);
    await settle();
    await without(world, server, SEGMENT);
    layOut(world);
    fireEvent.pointerUp(window, { clientX: 610, clientY: 10, pointerId: 1 });
    await settle();
    expect(headKeys(world)).toEqual([...STANDARD, AREAS, MONEY]);
    expect(said(world, 'Bölgeler moved to place 7')).toBe(true);
    await leave(world);
  });

  test('while its head has the focus, its width being set: the focus goes to the head in its place, and the keys are its own', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const menu = await openMenu(world, CLIENT, 'Müşteri');
    await person().click(within(menu).getByRole('menuitem', { name: 'Width' }));
    await person().click(
      await world.view.findByRole('menuitem', { name: 'Set with the arrow keys' }),
    );
    await settle();
    expect(headAt(world, CLIENT).hasAttribute('data-width-mode')).toBe(true);
    await press('ArrowRight');
    await without(world, server, SEGMENT);
    expectFocusOn(headAt(world, MONEY));
    expect(param(world, 'w')).toBeNull();
    await press('Enter');
    expect(param(world, 'sort')).toBe(MONEY);
    await leave(world);
  });

  test('while its menu is open: the menu goes, the focus on the head in its place', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    await openMenu(world, CLIENT, 'Müşteri');
    await without(world, server, SEGMENT);
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(headAt(world, MONEY));
    await leave(world);
  });
});
