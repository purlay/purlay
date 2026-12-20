/**
 * The List's cells as a keyboard meets them on the project's screen (D-446, the APG tree grid): → enters a row's cells, the
 * arrows walk them and keep the column across headings, the head and the foot; the row's own keys work the same from a cell;
 * the focused cell holds the tab stop; and the focus stays where it is through a long scroll and rows reordered around it.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  DOING,
  ITEMS,
  PROJECT_ID,
  STAGE,
  TASK,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const cellOf = (row: HTMLElement, column: string): HTMLElement =>
  must(row.querySelector<HTMLElement>(`[data-cell="${column}"]`));
const focused = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;
const columnFocused = (): string | null => focused()?.getAttribute('data-cell') ?? null;
const focusOn = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};
const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};
/** The columns an item's row walks, in their order. */
const walkOf = (row: HTMLElement): readonly string[] =>
  [...row.querySelectorAll('[data-cell]')].map((cell) => cell.getAttribute('data-cell') ?? '');

describe('a row’s cells', () => {
  test('→ on a leaf enters Item; → End Home walk the cells; ← on the first gives the row back; the cell holds the tab stop', async () => {
    const world = await open();
    const row = rowOf(world, 'Raf montajı');
    const walk = walkOf(row);
    expect(walk[0]).toBe('title');
    expect(walk).not.toContain('check');
    focusOn(row);
    await press('{ArrowRight}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'title'));
    // One tab stop in the grid: the cell's, the row's given up.
    expect(rowOf(world, 'Raf montajı').getAttribute('tabindex')).toBe('-1');
    expect(cellOf(rowOf(world, 'Raf montajı'), 'title').getAttribute('tabindex')).toBe('0');
    expect(world.main().querySelectorAll('[role="treegrid"] [tabindex="0"]')).toHaveLength(1);
    await press('{ArrowRight}');
    expect(columnFocused()).toBe(walk[1] ?? null);
    await press('{End}');
    expect(columnFocused()).toBe(walk.at(-1) ?? null);
    await press('{ArrowRight}');
    expect(columnFocused()).toBe(walk.at(-1) ?? null);
    await press('{Home}');
    expect(columnFocused()).toBe('title');
    await press('{ArrowLeft}');
    expect(focused()).toBe(rowOf(world, 'Raf montajı'));
    expect(rowOf(world, 'Raf montajı').getAttribute('tabindex')).toBe('0');
    expect(rowOf(world, 'Raf montajı').querySelector('[data-cell][tabindex]')).toBeNull();
    await leave(world);
  });

  test('Escape lets the chosen rows go first, staying on the cell; a second Escape gives the row back', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{ArrowRight}{ArrowRight}');
    await press(' ');
    expect(rowOf(world, 'Raf montajı').getAttribute('aria-selected')).toBe('true');
    await press('{Escape}');
    expect(rowOf(world, 'Raf montajı').getAttribute('aria-selected')).toBe('false');
    expect(columnFocused()).toBe('status');
    await press('{Escape}');
    expect(focused()).toBe(rowOf(world, 'Raf montajı'));
    await leave(world);
  });

  test('↓ keeps the column across a stage’s heading, remembered on lines that have no such cell; ⌘/Ctrl Home and End jump keeping it', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await press('{ArrowRight}{ArrowRight}');
    expect(columnFocused()).toBe('status');
    await press('{ArrowDown}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Tadilat firması seçimi'), 'status'));
    // Down past the add line and the next stage's heading, each focused as a row with no cell, to Raf montajı's Status.
    const raf = (): HTMLElement => rowOf(world, 'Raf montajı');
    const passed: (string | null)[] = [];
    do {
      await press('{ArrowDown}');
      passed.push(columnFocused());
    } while (passed.length < 5 && !raf().contains(focused()));
    expect(passed.slice(0, -1).every((column) => column === null)).toBe(true);
    expect(passed.length).toBeGreaterThan(1);
    expect(focused() === cellOf(raf(), 'status')).toBe(true);
    // The body's first line is the plan's first stage: a heading, so the row itself, the column kept for the next row.
    await press('{Control>}{Home}{/Control}');
    expect(focused()?.getAttribute('data-stage-row')).not.toBeNull();
    await press('{ArrowDown}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Kira sözleşmesi'), 'status'));
    await press('{Meta>}{ArrowDown}{/Meta}');
    expect(focused()?.getAttribute('role')).toBe('row');
    expect(focused()?.getAttribute('aria-rowindex')).toBe(
      String(
        Number(world.main().querySelector('[role="treegrid"]')?.getAttribute('aria-rowcount')) - 1,
      ),
    );
    await leave(world);
  });

  test('↑ from the first line enters the head in the column walked; ↓ comes back to it', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await press('{ArrowRight}{ArrowRight}');
    await press('{ArrowUp}{ArrowUp}');
    expect(focused()?.getAttribute('data-head-cell')).toBe('status');
    await press('{ArrowDown}');
    expect(focused()?.getAttribute('data-stage-row')).not.toBeNull();
    await press('{ArrowDown}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Kira sözleşmesi'), 'status'));
    // Escape from the head comes back to the row itself: the column let go.
    await press('{ArrowUp}{ArrowUp}{Escape}');
    await press('{ArrowDown}');
    expect(focused()).toBe(rowOf(world, 'Kira sözleşmesi'));
    await leave(world);
  });

  test('↓ from the last line enters the totals in the column walked (#1951); ← → walk them; ↑ and Escape come back', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{ArrowRight}{ArrowRight}');
    for (let step = 0; step < 4 && focused()?.closest('[data-list-totals]') === null; step++)
      await press('{ArrowDown}');
    const totals = must(world.main().querySelector<HTMLElement>('[data-list-totals]'));
    expect(focused()?.getAttribute('data-foot-cell')).toBe('status');
    expect(focused()?.getAttribute('tabindex')).toBe('0');
    expect(totals.getAttribute('aria-rowindex')).toBe(
      world.main().querySelector('[role="treegrid"]')?.getAttribute('aria-rowcount') ?? '',
    );
    // ↓ goes nowhere past the foot.
    await press('{ArrowDown}');
    expect(focused()?.getAttribute('data-foot-cell')).toBe('status');
    await press('{ArrowLeft}');
    expect(focused()?.getAttribute('data-foot-cell')).toBe('title');
    // ↑ back to the last line, Add stage, the row itself (it has no cells); on up past Add item, to Raf montajı's Item.
    await press('{ArrowUp}');
    expect(focused()?.getAttribute('role')).toBe('row');
    expect(focused()?.textContent).toContain('Add stage');
    await press('{ArrowUp}{ArrowUp}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'title'));
    await press('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(focused()?.getAttribute('data-foot-cell')).toBe('title');
    await press('{Escape}');
    expect(focused()?.getAttribute('role')).toBe('row');
    expect(focused()?.closest('[data-list-totals]')).toBeNull();
    // A jump from the totals goes to the first line, as from a row; ⌘↓ and ↓ come back to them.
    await press('{Meta>}{ArrowDown}{/Meta}{ArrowDown}');
    expect(focused()?.getAttribute('data-foot-cell')).not.toBeNull();
    await press('{Control>}{Home}{/Control}');
    expect(focused()?.getAttribute('aria-rowindex')).toBe('2');
    // The grid's one stop moved with it (a stage row's own buttons are stops of their own, D-429).
    expect(
      world
        .main()
        .querySelectorAll(
          '[role="row"][tabindex="0"], [data-cell][tabindex="0"], [data-head-cell][tabindex="0"], [data-foot-cell][tabindex="0"]',
        ),
    ).toHaveLength(1);
    await leave(world);
  });
});

describe('a row’s keys from one of its cells', () => {
  test('a number sets the status, I assigns to me', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(columnFocused()).not.toBeNull();
    await press('2');
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DOING } }]);
    await press('i');
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { assigneeId: IDS.me },
    });
    await leave(world);
  });

  test('Space chooses, Shift+↓ grows the range, ⌘A chooses every row', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await press('{ArrowRight}');
    await press(' ');
    expect(rowOf(world, 'Kira sözleşmesi').getAttribute('aria-selected')).toBe('true');
    await press('{Shift>}{ArrowDown}{/Shift}');
    expect(rowOf(world, 'Tadilat firması seçimi').getAttribute('aria-selected')).toBe('true');
    await press('{Meta>}a{/Meta}');
    expect(rowOf(world, 'Raf montajı').getAttribute('aria-selected')).toBe('true');
    await leave(world);
  });

  test('Shift+F10 opens the item’s menu; D and Enter on Due open its day picker in the cell, F2 on Status its menu (D-448)', async () => {
    const world = await open();
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{ArrowRight}');
    await press('{Shift>}{F10}{/Shift}');
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await press('{Escape}');
    focusOn(cellOf(rowOf(world, 'Raf montajı'), 'title'));
    await press('d');
    expect(world.here()).not.toContain('item=');
    // The day picker opens over the Due cell, the focus on the grid's day.
    expect(document.activeElement?.closest('[data-cell-editor] [role="grid"]')).not.toBeNull();
    await press('{Escape}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'due'));
    await press('{Enter}');
    expect(document.activeElement?.closest('[data-cell-editor] [role="grid"]')).not.toBeNull();
    await press('{Escape}');
    while (columnFocused() !== 'status' && columnFocused() !== null) await press('{ArrowLeft}');
    await press('{F2}');
    expect(document.querySelector('[role="menu"][data-cell-editor]')).not.toBeNull();
    expect(world.here()).not.toContain('item=');
    await press('{Escape}');
    await leave(world);
  });

  test('Enter or F2 on a cell nobody edits in place opens the item in the panel, with no field of its own open', async () => {
    const world = await open({ path: '?cols=status,createdBy' });
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await press('{ArrowRight}');
    while (columnFocused() !== 'createdBy' && columnFocused() !== null) await press('{ArrowRight}');
    expect(columnFocused()).toBe('createdBy');
    await press('{F2}');
    expect(world.here()).toContain(`item=${id(3)}`);
    expect(document.activeElement?.closest('[role="grid"]')).toBeNull();
    await leave(world);
  });
});

describe('a row that leaves what is shown', () => {
  test('hands the focus to the line beside it, the column kept, and says politely that it no longer matches the filters', async () => {
    const world = await open({ path: '?done=hide' });
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{ArrowRight}{ArrowRight}');
    expect(columnFocused()).toBe('status');
    // Done, under Hide finished: the row goes.
    await press('3');
    expect(world.main().textContent).not.toContain('Raf montajı');
    // Never to the page: to the nearest item left (Kira sözleşmesi is finished, so hidden too), in the column walked.
    expect(focused()).toBe(cellOf(rowOf(world, 'Tadilat firması seçimi'), 'status'));
    const said = [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
      .map((line) => line.textContent)
      .join(' ');
    expect(said.match(/[A-Z]+-6 no longer matches the filters/g)).toHaveLength(1);
    await leave(world);
  });
});

describe('an empty cell (D-458)', () => {
  /** What a cell draws for the eye (its hint, shown under the pointer) and what a screen reader is given. */
  const emptyOf = (cell: HTMLElement): { readonly hint: string | null; readonly said: string } => ({
    hint: cell.querySelector('[aria-hidden="true"]')?.textContent ?? null,
    said: [...cell.childNodes]
      .filter(
        (node) => !(node instanceof HTMLElement && node.getAttribute('aria-hidden') === 'true'),
      )
      .map((node) => node.textContent)
      .join(''),
  });

  test('draws no dash: who may fill it gets a hint, and a screen reader hears what it lacks', async () => {
    const world = await open({ path: '?cols=assignee,start,priority,estimate' });
    const row = rowOf(world, 'Raf montajı');
    expect(row.textContent).not.toContain('—');
    expect(emptyOf(cellOf(row, 'assignee'))).toEqual({ hint: 'Assign', said: 'Nobody' });
    expect(emptyOf(cellOf(row, 'start'))).toEqual({ hint: 'Pick a date', said: 'No start date' });
    expect(emptyOf(cellOf(row, 'priority'))).toEqual({ hint: 'Set priority', said: 'No priority' });
    expect(emptyOf(cellOf(row, 'estimate'))).toEqual({ hint: 'Add', said: 'No estimate' });
    await leave(world);
  });

  test('offers a guest, who changes nothing, no hint, and still names the blank', async () => {
    const world = await open({ path: '?cols=assignee,start,priority,estimate', guest: true });
    const row = rowOf(world, 'Raf montajı');
    expect(emptyOf(cellOf(row, 'start'))).toEqual({ hint: null, said: 'No start date' });
    expect(emptyOf(cellOf(row, 'priority'))).toEqual({ hint: null, said: 'No priority' });
    await leave(world);
  });
});

describe('the focus on a cell', () => {
  const MANY = 3_000;
  const many = [
    item(1, { typeId: STAGE, title: 'Plan' }),
    ...Array.from({ length: MANY }, (_, at) =>
      item(1_000 + at, {
        parentId: id(1),
        depth: 2,
        typeId: TASK,
        title: `İş ${String(at).padStart(4, '0')}`,
      }),
    ),
  ];

  test('stays on its cell through a scroll of 3 000 rows away and back', async () => {
    // The stage's branch open, as a person who opened it left it on this device.
    localStorage.setItem(`purlay.projects.expanded.${PROJECT_ID}`, JSON.stringify([id(1)]));
    const world = await open({ items: many });
    const row = rowOf(world, 'İş 0002');
    focusOn(row);
    await press('{ArrowRight}{ArrowRight}');
    const cell = cellOf(row, 'status');
    expect(focused()).toBe(cell);
    const grid = must(world.main().querySelector<HTMLElement>('[role="treegrid"]'));
    act(() => {
      grid.scrollTop = grid.scrollHeight;
      fireEvent.scroll(grid);
    });
    await settle();
    // Kept in the page, far from the window drawn: the focus never fell to the page.
    expect(cell.isConnected).toBe(true);
    expect(focused()).toBe(cell);
    await press('{ArrowDown}');
    expect(focused()).toBe(cellOf(rowOf(world, 'İş 0003'), 'status'));
    await leave(world);
  });

  test('stays on its row when rows are ordered anew around it, and ↓ goes on from there', async () => {
    const world = await open({ path: '?sort=title', items: [...ITEMS] });
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await press('{ArrowRight}{ArrowRight}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Kira sözleşmesi'), 'status'));
    // Someone renames its sibling after it to sort before it: the focused row moves down a place.
    const before = Number(rowOf(world, 'Kira sözleşmesi').getAttribute('aria-rowindex'));
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(4) ? { ...each, title: 'Ahşap tadilat' } : each)),
    );
    await settle();
    expect(Number(rowOf(world, 'Kira sözleşmesi').getAttribute('aria-rowindex'))).toBe(before + 1);
    expect(focused()).toBe(cellOf(rowOf(world, 'Kira sözleşmesi'), 'status'));
    // The tab stop moved with it: no other row took it.
    expect(rowOf(world, 'Ahşap tadilat').getAttribute('tabindex')).toBe('-1');
    expect(rowOf(world, 'Ahşap tadilat').querySelector('[data-cell][tabindex]')).toBeNull();
    const order = [...world.main().querySelectorAll<HTMLElement>('[role="row"][aria-rowindex]')]
      .filter((row) => row.closest('[data-list-totals]') === null)
      .toSorted(
        (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
      );
    const after = order[order.indexOf(rowOf(world, 'Kira sözleşmesi')) + 1];
    await press('{ArrowDown}');
    const now = focused();
    expect(now === after || now?.closest('[role="row"]') === after).toBe(true);
    await leave(world);
  });
});
