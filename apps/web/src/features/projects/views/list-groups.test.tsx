/**
 * A grouped List's headings as a person meets them on the project's screen (D-445): a group's row says whether it is open, folds
 * and opens on a click, Enter, ← and →, is walked to from its first item with ←, keeps its fold on the device, says it
 * politely; the Group menu folds and opens every group; the heading held under the column heads folds its group too.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  STAGE,
  clearToasts,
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

const FOLDS = `purlay.projects.folds.${IDS.me}.${PROJECT_ID}`;

beforeEach(() => {
  localStorage.removeItem(`${FOLDS}.status`);
  localStorage.removeItem(`${FOLDS}.plan`);
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

/** A group's heading row, by the words its pill starts with. */
const headingOf = (world: World, title: string): HTMLElement => {
  const found = [...world.main().querySelectorAll<HTMLElement>('[data-group-row]')].find((row) =>
    row.getAttribute('aria-label')?.startsWith(`${title},`),
  );
  if (found === undefined) throw new Error(`no group ${title}`);
  return found;
};

const headings = (world: World): readonly string[] =>
  [...world.main().querySelectorAll('[data-group-row]')].map(
    (row) => row.getAttribute('aria-expanded') ?? '',
  );

const focusOn = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};

/** What the screen says politely, in its status line. */
const saying = (world: World): string =>
  [...world.main().querySelectorAll('[role="status"]')].map((line) => line.textContent).join(' ');

/** A line said politely: the status line holds it. */
const said = async (world: World, words: string): Promise<void> => {
  await waitFor(() => {
    expect(saying(world)).toContain(words);
  });
};

describe('a group’s heading', () => {
  test('says it is open and what it holds, to a screen reader: its items, how many are late, its share done', async () => {
    const world = await open({ path: '?group=status' });
    const todo = headingOf(world, 'To do');
    expect(todo.getAttribute('role')).toBe('row');
    expect(todo.getAttribute('aria-level')).toBe('1');
    expect(todo.getAttribute('aria-expanded')).toBe('true');
    expect(todo.getAttribute('aria-label')).toBe('To do, 2 items, 1 late');
    await leave(world);
  });

  test('a click folds it and its items leave; it says so politely and keeps the fold on this device; a second click opens it', async () => {
    const world = await open({ path: '?group=status' });
    expect(world.main().textContent).toContain('Raf montajı');
    await person().click(headingOf(world, 'To do'));
    await settle();
    const todo = headingOf(world, 'To do');
    expect(todo.getAttribute('aria-expanded')).toBe('false');
    expect(world.main().textContent).not.toContain('Raf montajı');
    expect(world.main().textContent).not.toContain('Açılış daveti');
    // The other groups keep their items.
    expect(world.main().textContent).toContain('Kira sözleşmesi');
    await said(world, 'To do folded');
    expect(JSON.parse(localStorage.getItem(`${FOLDS}.status`) ?? 'null')).toHaveLength(1);
    // A click anywhere on the heading leaves the focus on it, so the arrows go on from there.
    expectFocusOn(todo);

    await person().click(todo);
    await settle();
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('true');
    expect(world.main().textContent).toContain('Raf montajı');
    await said(world, 'To do opened');
    expect(localStorage.getItem(`${FOLDS}.status`)).toBeNull();
    await leave(world);
  });

  test('its chevron folds it by a click on the pointer alone, without a second toggle from the row', async () => {
    const world = await open({ path: '?group=status' });
    const chevron = within(headingOf(world, 'To do')).getByRole('button');
    expect(chevron.getAttribute('tabindex')).toBe('-1');
    await person().click(chevron);
    await settle();
    // One click, one fold: the row's own click handler did not fold it back open.
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('false');
    await leave(world);
  });

  test('a fold kept on the device is there when the List is opened again, and the other groups are open', async () => {
    const first = await open({ path: '?group=status' });
    await person().click(headingOf(first, 'Done'));
    await settle();
    await leave(first);
    const again = await open({ path: '?group=status' });
    expect(headings(again)).toEqual(['true', 'true', 'false']);
    expect(again.main().textContent).not.toContain('Kira sözleşmesi');
    await leave(again);
  });

  test('Enter on it folds and opens it; Enter in a row of its items is not the heading’s', async () => {
    const world = await open({ path: '?group=status' });
    focusOn(headingOf(world, 'In progress'));
    await person().keyboard('{Enter}');
    await settle();
    expect(headingOf(world, 'In progress').getAttribute('aria-expanded')).toBe('false');
    expect(world.main().textContent).not.toContain('Tadilat firması seçimi');
    await person().keyboard('{Enter}');
    await settle();
    expect(headingOf(world, 'In progress').getAttribute('aria-expanded')).toBe('true');
    expect(world.main().textContent).toContain('Tadilat firması seçimi');
    // Another key is nothing to the heading.
    await person().keyboard('{Shift>}a{/Shift}');
    expect(headingOf(world, 'In progress').getAttribute('aria-expanded')).toBe('true');
    await leave(world);
  });

  test('← folds an open one and stays on it; → opens a folded one, then goes to its first item', async () => {
    const world = await open({ path: '?group=status' });
    focusOn(headingOf(world, 'To do'));
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('false');
    expect(world.main().textContent).not.toContain('Raf montajı');
    expectFocusOn(headingOf(world, 'To do'));
    // ← on a folded one has nowhere to go.
    await person().keyboard('{ArrowLeft}');
    await settle();
    expectFocusOn(headingOf(world, 'To do'));
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('false');
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('true');
    expectFocusOn(headingOf(world, 'To do'));
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(document.activeElement?.textContent).toContain('Açılış daveti');
    await leave(world);
  });

  test('← from an item at the top of a group goes back up to the group’s heading', async () => {
    const world = await open({ path: '?group=status' });
    focusOn(rowOf(world, 'Raf montajı'));
    await person().keyboard('{ArrowLeft}');
    await settle();
    expectFocusOn(headingOf(world, 'To do'));
    // Nothing else moved: the group is still open.
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('true');
    expect(world.main().textContent).toContain('Raf montajı');
    await leave(world);
  });
});

describe('Fold every group and Open every group in the Group menu', () => {
  const choose = async (world: World, name: string): Promise<void> => {
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    await person().click(await world.view.findByRole('menuitem', { name }));
    await settle();
  };

  test('a grouped List folds every group and says how many, opens them again and says it', async () => {
    const world = await open({ path: '?group=status' });
    await choose(world, 'Fold every group');
    expect(headings(world)).toEqual(['false', 'false', 'false']);
    expect(world.main().querySelectorAll('[data-item-row]')).toHaveLength(0);
    await said(world, '3 groups folded');
    expect(JSON.parse(localStorage.getItem(`${FOLDS}.status`) ?? '[]')).toHaveLength(3);
    await choose(world, 'Open every group');
    expect(headings(world)).toEqual(['true', 'true', 'true']);
    expect(world.main().querySelectorAll('[data-item-row]')).toHaveLength(4);
    await said(world, '3 groups opened');
    expect(localStorage.getItem(`${FOLDS}.status`)).toBeNull();
    await leave(world);
  });

  test('the plan’s stages fold and open the same way, the stages each a group', async () => {
    const world = await open();
    // The stages open, and below them a branch the plan starts closed: Plan's items are shown.
    expect(world.main().textContent).toContain('Kira sözleşmesi');
    await choose(world, 'Fold every group');
    expect(world.main().textContent).not.toContain('Kira sözleşmesi');
    expect(world.main().textContent).not.toContain('Raf montajı');
    expect(world.main().textContent).toContain('Plan');
    await said(world, '2 groups folded');
    await choose(world, 'Open every group');
    expect(world.main().textContent).toContain('Kira sözleşmesi');
    expect(world.main().textContent).toContain('Raf montajı');
    await said(world, '2 groups opened');
    await leave(world);
  });
});

describe('the heading held under the column heads', () => {
  const grid = (world: World): HTMLElement => within(world.main()).getByRole('treegrid');
  const held = (world: World): HTMLElement =>
    must(world.main().querySelector<HTMLElement>('[data-stuck-heading]'));
  const scrolled = (world: World, top: number): void => {
    act(() => {
      grid(world).scrollTop = top;
      fireEvent.scroll(grid(world));
    });
  };

  test('is drawn once the group’s first rows scroll under the head, hidden from a screen reader and out of the tab order', async () => {
    const world = await open({ path: '?group=status' });
    expect(held(world).textContent).toBe('');
    scrolled(world, 60);
    await settle();
    expect(held(world).getAttribute('aria-hidden')).toBe('true');
    expect(held(world).textContent).toContain('To do');
    expect(within(held(world)).getByRole('button', { hidden: true }).getAttribute('tabindex')).toBe(
      '-1',
    );
    await leave(world);
  });

  test('its chevron folds its group and takes the focus back to the heading when the focus was among the rows', async () => {
    const world = await open({ path: '?group=status' });
    focusOn(rowOf(world, 'Raf montajı'));
    scrolled(world, 60);
    await settle();
    await person().click(within(held(world)).getByRole('button', { hidden: true }));
    await settle();
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('false');
    expect(world.main().textContent).not.toContain('Raf montajı');
    expectFocusOn(headingOf(world, 'To do'));
    await leave(world);
  });

  test('its chevron folds its group from outside the List, the focus left where it was', async () => {
    const world = await open({ path: '?group=status' });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    scrolled(world, 60);
    await settle();
    await person().click(within(held(world)).getByRole('button', { hidden: true }));
    await settle();
    expect(headingOf(world, 'To do').getAttribute('aria-expanded')).toBe('false');
    expect(grid(world).contains(document.activeElement)).toBe(false);
    await leave(world);
  });

  test('in the plan the stage’s heading is held and its chevron folds the stage', async () => {
    const world = await open();
    scrolled(world, 60);
    await settle();
    expect(held(world).textContent).toContain('Plan');
    await person().click(within(held(world)).getByRole('button', { hidden: true }));
    await settle();
    expect(stageExpanded(world, 'Plan')).toBe('false');
    await leave(world);
  });
});

describe('a grouping of a project whose stages hold no item yet (#1984)', () => {
  const stagesAlone = ITEMS.filter((item) => item.typeId === STAGE);
  const emptyRow = (world: World): HTMLElement =>
    must(world.main().querySelector<HTMLElement>('[data-empty-row]')?.closest('[role="row"]'));

  test('says there is nothing to group between the heads and the totals, and its New item opens the window', async () => {
    const world = await open({ path: '?group=priority', items: stagesAlone });
    const row = emptyRow(world);
    expect(row.textContent).toContain('No items to group yet.');
    expect(world.main().querySelector('[data-list-totals]')?.textContent).toContain(
      '0 items shown',
    );
    await person().click(within(row).getByRole('button', { name: 'New item' }));
    expect(await world.view.findByRole('dialog', { name: /^New item/ })).toBeDefined();
    await leave(world);
  });

  test('Enter on the line opens it too', async () => {
    const world = await open({ path: '?group=status', items: stagesAlone });
    focusOn(emptyRow(world));
    await person().keyboard('{Enter}');
    expect(await world.view.findByRole('dialog', { name: /^New item/ })).toBeDefined();
    await leave(world);
  });

  test('a guest reads the same words and is offered nothing', async () => {
    const world = await open({ path: '?group=priority', items: stagesAlone, guest: true });
    expect(emptyRow(world).textContent).toBe('No items to group yet.');
    focusOn(emptyRow(world));
    await person().keyboard('{Enter}');
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('by its stages the same project draws its stages, and no such line', async () => {
    const world = await open({ items: stagesAlone });
    expect(world.main().querySelectorAll('[data-stage-row]')).toHaveLength(2);
    expect(world.main().querySelector('[data-empty-row]')).toBeNull();
    await leave(world);
  });

  test('a search that finds a stage alone says nothing matches, and Clear search brings the groups back', async () => {
    const world = await open({ path: '?group=status' });
    fireEvent.change(within(world.main()).getByRole('searchbox', { name: 'Search items' }), {
      target: { value: 'Hazırlık' },
    });
    await waitFor(() => {
      expect(world.main().textContent).toContain('Clear search');
    });
    expect(world.main().querySelector('[data-empty-row]')).toBeNull();
    await person().click(within(world.main()).getByRole('button', { name: 'Clear search' }));
    await settle();
    expect(headings(world)).toEqual(['true', 'true', 'true']);
    await leave(world);
  });
});

const stageExpanded = (world: World, title: string): string | null =>
  must(
    [...world.main().querySelectorAll<HTMLElement>('[data-stage-row]')].find((row) =>
      row.textContent.includes(title),
    ),
  ).getAttribute('aria-expanded');
