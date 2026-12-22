/**
 * A Board view's hidden columns (D-464): a column hidden from its menu and shown again from the row's end, the empty ones
 * hidden from the Group menu, every column gone said in the board's place, kept in the address as `lanes=` and `empty=hidden`.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { SavedViewReceived, UpdateSavedViewRequest } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DOING,
  DONE,
  ITEMS,
  PROJECT_ID,
  TODO,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { groupingLaneKeys, shownLanes, type BoardLane } from './board-lanes';

installDom();
tallViewports();

const columnNames = (world: World): string[] =>
  [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')].map(
    (column) => column.getAttribute('aria-label') ?? '',
  );
const lanesParam = (world: World): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get('lanes');
const emptyParam = (world: World): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get('empty');
const hiddenButton = (world: World): HTMLElement | null =>
  world.main().querySelector<HTMLElement>('[data-hidden-lanes] button');

/** Chooses Hide column in a column's menu, by its name. */
const hideColumn = async (world: World, status: string): Promise<void> => {
  await person().click(within(world.main()).getByRole('button', { name: `More for ${status}` }));
  await person().click(await world.view.findByRole('menuitem', { name: 'Hide column' }));
  await settle();
};

/** Carries a card by the pointer from one drawn column to another, each 300 wide side by side (`board-grouping.test.tsx`). */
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

describe('a Board view’s hidden columns (D-464)', () => {
  test('Hide column takes it out of the view and the address; the focus goes to the hidden columns’ button, and it is said', async () => {
    const world = await open({ path: '?view=board' });
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await hideColumn(world, 'In progress');
    expect(columnNames(world)).toEqual(['To do, 2 items', 'Done, 1 item']);
    expect(lanesParam(world)).toBe(DOING);
    expectFocusOn(hiddenButton(world));
    expect(hiddenButton(world)?.textContent).toBe('1 hidden column');
    await world.view.findByText('In progress hidden');
    // Its card is drawn nowhere, as a filtered one: no section takes it, and no drop can reach the column.
    expect(world.main().querySelector(`[data-board-column="${DOING}"]`)).toBeNull();
    expect(within(world.main()).queryByRole('listitem', { name: /Tadilat/ })).toBeNull();
    await leave(world);
  });

  test('a guest, who changes nothing in the project, hides a column too: a choice of their own view', async () => {
    const world = await open({ path: '?view=board', guest: true });
    await person().click(within(world.main()).getByRole('button', { name: 'More for Done' }));
    const menu = await world.view.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((choice) => choice.textContent),
    ).toEqual(['Collapse column', 'Hide column']);
    await person().click(within(menu).getByRole('menuitem', { name: 'Hide column' }));
    await settle();
    expect(lanesParam(world)).toBe(DONE);
    await leave(world);
  });

  test('the hidden columns’ menu shows one again, its menu then holding the focus, and Show all columns the rest', async () => {
    const world = await open({ path: `?view=board&lanes=${DOING},${DONE}` });
    expect(columnNames(world)).toEqual(['To do, 2 items']);
    expect(hiddenButton(world)?.textContent).toBe('2 hidden columns');
    await person().click(must(hiddenButton(world)));
    const menu = await world.view.findByRole('menu');
    within(menu).getByRole('group', { name: 'Hidden columns' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((choice) => choice.textContent),
    ).toEqual(['Show In progress', 'Show Done', 'Show all columns']);
    await person().click(within(menu).getByRole('menuitem', { name: 'Show Done' }));
    await settle();
    expect(columnNames(world)).toEqual(['To do, 2 items', 'Done, 1 item']);
    expect(lanesParam(world)).toBe(DOING);
    expectFocusOn(within(world.main()).getByRole('button', { name: 'More for Done' }));
    await person().click(must(hiddenButton(world)));
    await person().click(await world.view.findByRole('menuitem', { name: 'Show In progress' }));
    await settle();
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    expect(lanesParam(world)).toBeNull();
    // The last one shown takes the button away; the focus is on the column that came back, never on the page.
    expect(hiddenButton(world)).toBeNull();
    expectFocusOn(within(world.main()).getByRole('button', { name: 'More for In progress' }));
    await leave(world);
  });

  test('Show all columns in the hidden columns’ menu shows every one hidden by key, the empty ones staying as the view says', async () => {
    const world = await open({
      path: `?view=board&lanes=${DOING},${DONE}&empty=hidden&only=mine`,
    });
    expect(columnNames(world)).toEqual([]);
    // Every column gone, some by key: the board's place says the view hides them, and its button shows them all.
    within(world.main()).getByText('This view hides every column');
    await leave(world);
    const shown = await open({ path: `?view=board&lanes=${DOING},${DONE}` });
    await person().click(must(hiddenButton(shown)));
    await person().click(await shown.view.findByRole('menuitem', { name: 'Show all columns' }));
    await settle();
    expect(lanesParam(shown)).toBeNull();
    expect(columnNames(shown)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await shown.view.findByText('All columns shown');
    // The first column shown again holds the focus.
    expectFocusOn(within(shown.main()).getByRole('button', { name: 'More for In progress' }));
    await leave(shown);
  });

  test('at the cap a view hides no more: Hide column says why and writes nothing', async () => {
    // Thirty-three people no longer in the workspace, each with a card, so thirty-three columns by person.
    const former = Array.from({ length: 33 }, (_, at) =>
      item(100 + at, { title: `Eski ${String(at)}`, assigneeId: id(900 + at) }),
    );
    const hidden = former.slice(0, 32).map((each) => each.assigneeId ?? '');
    const world = await open({
      path: `?view=board&group=assignee&lanes=${hidden.join(',')}`,
      items: [...ITEMS, ...former],
    });
    expect(hiddenButton(world)?.textContent).toBe('32 hidden columns');
    const before = world.here();
    await person().click(within(world.main()).getByRole('button', { name: 'More for Nobody' }));
    const hide = await world.view.findByRole('menuitem', { name: /^Hide column/ });
    expect(hide.getAttribute('aria-disabled')).toBe('true');
    expect(hide.textContent).toContain('A view hides at most 32 columns');
    await person().click(hide);
    await settle();
    expect(world.here()).toBe(before);
    await leave(world);
  });

  test('the Group menu brings the hidden columns back too, a way to them that no scroll of the row hides (#2210)', async () => {
    // A key of the other grouping, left from before, is no column here and is not counted.
    const world = await open({ path: `?view=board&lanes=${DOING},${DONE},${IDS.alice}` });
    const group = within(world.main()).getByRole('button', { name: /^Group/ });
    expect(group.textContent).toBe('GroupStatus· 2 hidden');
    await person().click(group);
    await person().click(
      within(await world.view.findByRole('menu')).getByRole('menuitem', {
        name: 'Show 2 hidden columns',
      }),
    );
    await settle();
    expect(lanesParam(world)).toBeNull();
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await world.view.findByText('All columns shown');
    // None hidden now: the button says none, and the menu no longer offers it.
    expect(group.textContent).toBe('GroupStatus');
    await person().click(group);
    expect(
      within(await world.view.findByRole('menu')).queryByRole('menuitem', {
        name: /hidden column/,
      }),
    ).toBeNull();
    await leave(world);
  });

  test('the Group button counts the columns the row’s end does: a person hidden whose cards the filter leaves out is no column (#2210)', async () => {
    const world = await open({ path: `?view=board&group=assignee&lanes=${IDS.alice}&only=mine` });
    expect(hiddenButton(world)).toBeNull();
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toBe(
      'GroupAssignee',
    );
    await leave(world);
  });

  test('Hide empty columns, in the Group menu, stays open on its check and leaves out the columns the filter empties', async () => {
    const world = await open({ path: '?view=board&only=mine' });
    expect(columnNames(world)).toEqual(['To do, 0 items', 'In progress, 1 item', 'Done, 0 items']);
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    const check = within(menu).getByRole('menuitemcheckbox', { name: 'Hide empty columns' });
    expect(check.getAttribute('aria-checked')).toBe('false');
    await person().click(check);
    await settle();
    expect(emptyParam(world)).toBe('hidden');
    expect(columnNames(world)).toEqual(['In progress, 1 item']);
    // Still open, the check now on: a view option is seen to work at once.
    expect(
      within(await world.view.findByRole('menu'))
        .getByRole('menuitemcheckbox', { name: 'Hide empty columns' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    await leave(world);
  });

  test('with empty columns hidden, a column a drop empties is gone once the drop is taken', async () => {
    const world = await open({ path: '?view=board&empty=hidden' });
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await carry(world, /Tadilat/, 1, 0);
    expect(world.updated).toMatchObject([{ itemId: id(4), request: { status: TODO } }]);
    expect(columnNames(world)).toEqual(['To do, 3 items', 'Done, 1 item']);
    await leave(world);
  });

  test('a card moved by its number key into a hidden column leaves the board; showing the column later does not pull the focus to it', async () => {
    const world = await open({ path: `?view=board&lanes=${DONE}` });
    const card = within(world.main()).getByRole('listitem', { name: /^IZM-6 / });
    act(() => {
      card.focus();
    });
    await person().keyboard('3');
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DONE } }]);
    expect(within(world.main()).queryByRole('listitem', { name: /^IZM-6 / })).toBeNull();
    // The Board's Tab stop stays on a card it draws.
    const stops = [...world.main().querySelectorAll<HTMLElement>('[role="listitem"]')].filter(
      (each) => each.tabIndex === 0,
    );
    expect(stops.map((each) => each.getAttribute('aria-label')?.split(' ')[0])).toEqual(['IZM-5']);
    // The focus goes to the card beside where it was, as for a card a filter takes away, never to the page.
    expectFocusOn(must(stops[0]));
    // Its menu still reaches every status, the hidden one among them.
    await person().click(within(must(stops[0])).getByRole('button', { name: 'More for IZM-5' }));
    expect(
      (await world.view.findAllByRole('menuitemradio')).map((choice) => choice.textContent),
    ).toEqual(['To do', 'In progress2', 'Done3']);
    await person().keyboard('{Escape}');
    await settle();
    await person().click(must(hiddenButton(world)));
    await person().click(await world.view.findByRole('menuitem', { name: 'Show Done' }));
    await settle();
    expectFocusOn(within(world.main()).getByRole('button', { name: 'More for Done' }));
    await leave(world);
  });

  test('every column hidden says so in the board’s place, and Show all columns brings them back', async () => {
    const world = await open({ path: `?view=board&lanes=${TODO},${DOING},${DONE}` });
    expect(columnNames(world)).toEqual([]);
    expect(hiddenButton(world)).toBeNull();
    const main = within(world.main());
    main.getByText('No columns to show');
    main.getByText('This view hides every column');
    await person().click(main.getByRole('button', { name: 'Show all columns' }));
    await settle();
    expect(lanesParam(world)).toBeNull();
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item', 'Done, 1 item']);
    await leave(world);
  });

  test('the last column hidden from its menu leaves the focus on the board’s Show all columns, never on the page', async () => {
    const world = await open({ path: `?view=board&lanes=${TODO},${DOING}` });
    expect(columnNames(world)).toEqual(['Done, 1 item']);
    await person().click(within(world.main()).getByRole('button', { name: 'More for Done' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Hide column' }));
    await settle();
    expect(columnNames(world)).toEqual([]);
    expect(lanesParam(world)).toBe([DOING, DONE, TODO].sort().join(','));
    expectFocusOn(within(world.main()).getByRole('button', { name: 'Show all columns' }));
    await leave(world);
  });

  test('every column empty with empty ones hidden offers Show empty columns, which turns the check off', async () => {
    // A plan of stages alone: a stage has no card, so every column is empty (a filter that keeps nothing is the screen's own).
    const world = await open({
      path: '?view=board&empty=hidden',
      items: ITEMS.filter((each) => each.parentId === null),
    });
    expect(columnNames(world)).toEqual([]);
    const main = within(world.main());
    main.getByText('No column has an item, and empty columns are hidden');
    await person().click(main.getByRole('button', { name: 'Show empty columns' }));
    await settle();
    expect(emptyParam(world)).toBeNull();
    expect(columnNames(world)).toEqual(['To do, 0 items', 'In progress, 0 items', 'Done, 0 items']);
    await leave(world);
  });

  test('a hide writes only the keys of the grouping on screen: a stale key and the other grouping’s go, a person hidden under a filter stays', async () => {
    const world = await open({ path: `?view=board&lanes=gone-status,nobody,${TODO}` });
    expect(columnNames(world)).toEqual(['In progress, 1 item', 'Done, 1 item']);
    // A key the grouping does not draw does nothing, and is not counted.
    expect(hiddenButton(world)?.textContent).toBe('1 hidden column');
    await hideColumn(world, 'Done');
    expect(lanesParam(world)?.split(',')).toEqual([TODO, DONE].sort());
    await leave(world);
  });

  test('by person, hidden people are kept while a filter leaves them no card', async () => {
    const items = [...ITEMS, item(7, { title: 'Boya', assigneeId: null })];
    const world = await open({
      path: `?view=board&group=assignee&lanes=${IDS.alice}&only=mine`,
      items,
    });
    expect(columnNames(world)).toEqual(['Dogancan, 1 item', 'Nobody, 0 items']);
    await hideColumn(world, 'Nobody');
    expect(lanesParam(world)?.split(',')).toEqual([IDS.alice, 'nobody'].sort());
    await leave(world);
  });
});

describe('a saved Board view’s hidden columns (D-464)', () => {
  const boardView = (definition: SavedViewReceived['definition']): SavedViewReceived => ({
    id: id(520),
    projectId: PROJECT_ID,
    name: 'Stand-up',
    kind: 'board',
    visibility: 'personal',
    definition,
    createdBy: IDS.me,
    position: 0,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
  });

  test('opens as saved, unmodified; a column hidden is saved over it with the keys sorted and pruned', async () => {
    // Saved by another client in its own order, a stale key among them: read as this build keeps them, nothing modified.
    const saved = boardView({ v: 1, lanes: { hidden: [DONE, 'gone-status'], empty: 'hidden' } });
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
    expect(columnNames(world)).toEqual(['To do, 2 items', 'In progress, 1 item']);
    const main = within(world.main());
    expect(main.queryByText('Modified')).toBeNull();
    await hideColumn(world, 'To do');
    expect(main.getAllByText('Modified').length).toBeGreaterThan(0);
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    // The write prunes the key no column of the grouping has.
    expect(saves.map((save) => save.definition)).toEqual([
      { v: 1, lanes: { hidden: [DONE, TODO].sort(), empty: 'hidden' } },
    ]);
    await leave(world);
  });
});

describe('the columns a Board draws (D-464)', () => {
  const lane = (laneId: string): BoardLane => ({
    kind: 'person',
    id: laneId,
    name: laneId,
    assigneeId: laneId === 'nobody' ? null : laneId,
    face: null,
  });
  const counts = new Map([
    ['a', 2],
    ['b', 0],
    ['nobody', 1],
  ]);
  const count = (laneId: string): number => counts.get(laneId) ?? 0;
  const lanes = ['a', 'b', 'nobody'].map(lane);

  test('without the hidden by key, and with empty ones hidden without those with no card', () => {
    const ids = (shown: readonly BoardLane[]): string[] => shown.map((each) => each.id);
    // None left out: the same list, so nothing worked out from it is worked out again.
    expect(shownLanes(lanes, new Set(['x']), true, (laneId) => count(laneId) + 1)).toBe(lanes);
    expect(ids(shownLanes(lanes, new Set(['a']), false, count))).toEqual(['b', 'nobody']);
    expect(ids(shownLanes(lanes, new Set(), true, count))).toEqual(['a', 'nobody']);
    expect(ids(shownLanes(lanes, new Set(['nobody', 'x']), true, count))).toEqual(['a']);
  });

  test('a grouping’s keys: the statuses, or nobody, the members and every assignee of the items', () => {
    expect([
      ...groupingLaneKeys({
        grouping: { kind: 'status' },
        statuses: [],
        members: [],
        items: ITEMS,
      }),
    ]).toEqual([]);
    const byPerson = groupingLaneKeys({
      grouping: { kind: 'person' },
      statuses: [],
      members: [],
      items: [...ITEMS, item(9, { assigneeId: id(990) })],
    });
    expect([...byPerson].sort()).toEqual(['nobody', IDS.alice, IDS.me, id(990)].sort());
  });
});
