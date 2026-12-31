/**
 * The Fields window holds the List's own columns and the project's fields together, in the view's order, shown above and hidden
 * below, and moves them by a drag, by Alt+↑/↓ and by single presses on a row's grip (WCAG 2.5.7), by the one rule of order the
 * heads use; and the head row's "+" offers the hidden columns before a new field (#2273).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, createEvent, fireEvent, within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot } from '@purlay/types';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { holdMenuFade } from '../../../testing/menu-fade';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const SEGMENT: ProjectField = { id: id(950), name: 'Müşteri', kind: 'text' };
const BUDGET: ProjectField = {
  id: id(960),
  name: 'Bütçe',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 0 },
};
const FIELDS = [SEGMENT, BUDGET];
const [CLIENT, MONEY] = [`f:${SEGMENT.id}`, `f:${BUDGET.id}`];

const serving = (fields: readonly ProjectField[] = FIELDS): Partial<Api> => ({
  projectSnapshot: (): Promise<ProjectSnapshot> =>
    Promise.resolve<ProjectSnapshot>({
      projectId: PROJECT_ID,
      items: [...ITEMS],
      links: [],
      linkedItems: [],
      fields: [...fields],
    }),
});

const address = (query: Record<string, string>): string =>
  `?${new URLSearchParams(query).toString()}`;
const cols = (world: World): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get('cols');
const headKeys = (world: World): readonly string[] =>
  [...world.main().querySelectorAll<HTMLElement>('[data-head-col]')].map(
    (each) => each.dataset['headCol'] ?? '',
  );

const openWindow = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
  return await world.view.findByRole('dialog', { name: 'The List’s columns' });
};
/** The names a section of the window lists, in order, Item among the shown ones. */
const listed = (dialog: HTMLElement, heading: string): readonly string[] =>
  within(within(dialog).getByRole('list', { name: heading }))
    .getAllByRole('listitem')
    .map((line) => line.querySelector('[role="checkbox"]')?.getAttribute('aria-label') ?? 'Item');
const box = (dialog: HTMLElement, name: string): HTMLElement =>
  within(dialog).getByRole('checkbox', { name });
const row = (dialog: HTMLElement, name: string): HTMLElement =>
  must(box(dialog, name).closest('li'));
const grip = (dialog: HTMLElement, name: string): HTMLElement =>
  within(dialog).getByRole('button', { name: `Move ${name}` });
const saidIn = (dialog: HTMLElement): string | null =>
  within(dialog).getByRole('status').textContent;

describe('the window’s columns', () => {
  test('lists the built-in columns and the fields together in the view’s order, hidden ones below', async () => {
    const world = await open({
      over: serving(),
      path: address({ cols: `status,${MONEY},assignee` }),
    });
    const dialog = await openWindow(world);
    expect(listed(dialog, 'Shown columns')).toEqual([
      'Item',
      'Status',
      'Bütçe',
      'Assignee',
      'Müşteri',
    ]);
    expect(listed(dialog, 'Hidden')).toEqual([
      'Start',
      'Due',
      'Priority',
      'Estimate',
      'Labels',
      'Created by',
      'Last edited by',
      'Last edited',
    ]);
    // A hidden column has no place the address keeps: no grip to move it by, and no width to say.
    expect(within(dialog).queryByRole('button', { name: 'Move Start' })).toBeNull();
    expect(row(dialog, 'Start').textContent).not.toContain('px');
    expect(row(dialog, 'Bütçe').textContent).toContain('px');
    await expectNoAxeViolations(dialog);
    await leave(world);
  });

  test('a field moves by Alt+↑ past a built-in column, the head and the address with it', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    box(dialog, 'Müşteri').focus();
    await person().keyboard('{Alt>}{ArrowUp}{/Alt}');
    await settle();
    expect(headKeys(world).slice(-3)).toEqual([CLIENT, 'estimate', MONEY]);
    expect(cols(world)).toBe(`status,assignee,due,priority,${CLIENT},estimate`);
    expect(saidIn(dialog)).toBe('Müşteri moved to place 6');
    expectFocusOn(box(dialog, 'Müşteri'));
    // Back where it stands by itself: the address says nothing of it.
    await person().keyboard('{Alt>}{ArrowDown}{/Alt}');
    await settle();
    expect(cols(world)).toBeNull();
    await leave(world);
  });

  test('a row’s grip moves it by single presses, saying why it cannot go further, the focus staying on the grip', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    await person().click(grip(dialog, 'Status'));
    let menu = await world.view.findByRole('menu', { name: 'Move Status' });
    const up = within(menu).getByRole('menuitem', { name: 'Move up' });
    expect(up.getAttribute('aria-disabled')).toBe('true');
    await person().click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await settle();
    expect(cols(world)).toBe('assignee,status,due,priority,estimate');
    expect(saidIn(dialog)).toBe('Status moved to place 3');
    expectFocusOn(grip(dialog, 'Status'));

    await person().click(grip(dialog, 'Bütçe'));
    menu = await world.view.findByRole('menu', { name: 'Move Bütçe' });
    expect(
      within(menu).getByRole('menuitem', { name: 'Move down' }).getAttribute('aria-disabled'),
    ).toBe('true');
    await person().click(within(menu).getByRole('menuitem', { name: 'Move up' }));
    await settle();
    expect(headKeys(world).slice(-2)).toEqual([MONEY, CLIENT]);
    await leave(world);
  });

  test('gone elsewhere while a row’s menu fades, the person keeps the focus: its grip does not take it (#2624)', async () => {
    const fade = holdMenuFade();
    try {
      const world = await open({ over: serving() });
      const dialog = await openWindow(world);
      // Taken before the menu opens: while it is open, the rest of the page is out of the accessibility tree.
      const elsewhere = box(dialog, 'Start');
      await person().click(grip(dialog, 'Status'));
      await world.view.findByRole('menu', { name: 'Move Status' });
      await person().keyboard('{Escape}');
      act(() => {
        elsewhere.focus();
      });
      fade.end();
      await settle();
      expect(world.view.queryByRole('menu')).toBeNull();
      expectFocusOn(elsewhere);
      await leave(world);
    } finally {
      fade.release();
    }
  });

  test('a row dropped on the lower half of another lands after it, so a column reaches the end', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    const carried = { effectAllowed: '', setData: (): void => undefined };
    fireEvent.dragStart(row(dialog, 'Status'), { dataTransfer: carried });
    // The test's DOM gives a drag event no pointer place and a row no box: a point below the row's middle is said on the event.
    for (const make of [createEvent.dragOver, createEvent.drop]) {
      const event = make(row(dialog, 'Bütçe'));
      Object.defineProperty(event, 'clientY', { value: 20 });
      fireEvent(row(dialog, 'Bütçe'), event);
    }
    await settle();
    expect(headKeys(world).at(-1)).toBe('status');
    expect(saidIn(dialog)).toBe('Status moved to place 8');
    await leave(world);
  });

  test('a column shown from the hidden ones keeps the focus on its box; a field hidden goes below', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    await person().click(box(dialog, 'Start'));
    await settle();
    expect(listed(dialog, 'Shown columns')).toContain('Start');
    expectFocusOn(box(dialog, 'Start'));
    await person().click(box(dialog, 'Müşteri'));
    await settle();
    expect(listed(dialog, 'Hidden')).toContain('Müşteri');
    expectFocusOn(box(dialog, 'Müşteri'));
    expect(headKeys(world)).not.toContain(CLIENT);
    await leave(world);
  });

  test('Show the default fields gives a moved field its standing place back', async () => {
    const world = await open({
      over: serving(),
      path: address({ cols: `${MONEY},status,assignee,due,priority,estimate` }),
    });
    const dialog = await openWindow(world);
    await person().click(within(dialog).getByRole('button', { name: 'Show the default fields' }));
    await settle();
    expect(cols(world)).toBeNull();
    expect(headKeys(world).slice(-2)).toEqual([CLIENT, MONEY]);
    await leave(world);
  });

  test('a field’s changed width is said with its way back to the standard one', async () => {
    const world = await open({ over: serving(), path: address({ w: `${MONEY}.200` }) });
    const dialog = await openWindow(world);
    await person().click(within(dialog).getByRole('button', { name: /^Bütçe: 200px/ }));
    await settle();
    expect(new URLSearchParams(world.here().split('?')[1] ?? '').get('w')).toBeNull();
    expectFocusOn(box(dialog, 'Bütçe'));
    await leave(world);
  });

  test('who may not manage the fields shows, hides and moves them, and sees no way to make one', async () => {
    const world = await open({ role: 'member', over: serving() });
    const dialog = await openWindow(world);
    expect(within(dialog).queryByRole('button', { name: 'Add field' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Options for/ })).toBeNull();
    await person().click(grip(dialog, 'Bütçe'));
    const menu = await world.view.findByRole('menu', { name: 'Move Bütçe' });
    await person().click(within(menu).getByRole('menuitem', { name: 'Move up' }));
    await settle();
    expect(headKeys(world).slice(-2)).toEqual([MONEY, CLIENT]);
    await person().click(box(dialog, 'Müşteri'));
    await settle();
    expect(headKeys(world)).not.toContain(CLIENT);
    await leave(world);
  });

  test('only a row that can move says how: a hidden one’s box does not', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    const hint = box(dialog, 'Müşteri').getAttribute('aria-describedby');
    expect(document.getElementById(hint ?? '')?.textContent).toBeTruthy();
    expect(box(dialog, 'Start').getAttribute('aria-describedby')).toBeNull();
    await leave(world);
  });

  test('a cut name is said whole under the keys, and one Escape still closes the window', async () => {
    const world = await open({ over: serving() });
    const dialog = await openWindow(world);
    const label = must(row(dialog, 'Müşteri').querySelector('label'));
    label.style.textOverflow = 'ellipsis';
    Object.defineProperty(label, 'scrollWidth', { configurable: true, value: 240 });
    Object.defineProperty(label, 'clientWidth', { configurable: true, value: 120 });
    act(() => {
      box(dialog, 'Müşteri').focus();
    });
    expect(world.view.getByRole('tooltip').textContent).toBe('Müşteri');
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.view.queryByRole('tooltip')).toBeNull();
    await leave(world);
  });

  test('opened from the keyboard, the focus is on the first column’s box', async () => {
    const world = await open({ over: serving() });
    const trigger = within(world.main()).getByRole('button', { name: /^Fields/ });
    trigger.focus();
    await person().keyboard('{Enter}');
    const dialog = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    expectFocusOn(box(dialog, 'Status'));
    await leave(world);
  });
});

const addButton = (world: World): HTMLElement =>
  must(world.main().querySelector<HTMLElement>('[data-add-field]'));

describe('the head row’s "+"', () => {
  test('offers the hidden columns first, then a new field; a chosen one is shown and takes the focus', async () => {
    const world = await open({ over: serving() });
    await person().click(addButton(world));
    const menu = await world.view.findByRole('menu', { name: 'Add column' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((each) => each.querySelector('.truncate')?.textContent)).toEqual([
      'Start',
      'Labels',
      'Created by',
      'Last edited by',
      'Last edited',
      'New field',
    ]);
    await person().click(within(menu).getByRole('menuitem', { name: 'Start' }));
    await settle();
    expect(headKeys(world)).toContain('start');
    expect(cols(world)).toBe('status,assignee,start,due,priority,estimate');
    expectFocusOn(must(world.main().querySelector<HTMLElement>('[data-head-col="start"]')));
    expect(world.view.getByText('Start shown')).toBeDefined();
    await leave(world);
  });

  test('New field opens today’s kind menu', async () => {
    const world = await open({ over: serving() });
    await person().click(addButton(world));
    const menu = await world.view.findByRole('menu', { name: 'Add column' });
    const sub = within(menu).getByRole('menuitem', { name: 'New field' });
    expect(sub.textContent).toContain('2/8');
    sub.focus();
    await person().keyboard('{ArrowRight}');
    const kinds = await world.view.findByRole('menu', { name: 'New field' });
    expect(within(kinds).getByText('2/8 fields in use')).toBeDefined();
    await leave(world);
  });

  test('with no column hidden it opens the kind menu straight away', async () => {
    const world = await open({
      over: serving(),
      path: address({
        cols: 'status,assignee,start,due,priority,estimate,labels,createdBy,editedBy,edited',
      }),
    });
    await person().click(addButton(world));
    const menu = await world.view.findByRole('menu', { name: 'Add field' });
    expect(within(menu).getByText('2/8 fields in use')).toBeDefined();
    expect(within(menu).queryByRole('menuitem', { name: 'New field' })).toBeNull();
    await leave(world);
  });
});
