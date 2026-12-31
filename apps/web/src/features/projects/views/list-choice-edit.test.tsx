/**
 * The List's cells chosen in place (D-448, plan PR 9) on the project's screen, by the keys alone: Enter on a cell opens its menu
 * or picker, a digit chooses a status or a priority by its place, the assignee's picker searches first (I is typed there, never
 * Assign to me), D opens the due date's picker from the row; a choice is sent against the item as the editor opened, Escape
 * sends nothing, and the focus comes back to the cell either way. A person who may not change items opens none.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { ProjectLabel } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import type { Api } from '../../../data/api';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { spokenWords } from '../../../testing/spoken-words';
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
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const EVERY_FIELD = '?cols=status,assignee,start,due,priority,estimate';
const OPENED_AT = must(ITEMS.find((each) => each.id === id(6))).updatedAt;

const cellOf = (row: HTMLElement, column: string): HTMLElement =>
  must(row.querySelector<HTMLElement>(`[data-cell="${column}"]`));
const focused = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;
const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};
/** Onto a row's cell by the keys, as a person comes to it: the row, then → until the cell (D-446). */
const ontoCell = async (row: HTMLElement, column: string): Promise<void> => {
  act(() => {
    row.focus();
  });
  for (let step = 0; step < 8 && focused()?.getAttribute('data-cell') !== column; step += 1)
    await press('{ArrowRight}');
  expect(focused()?.getAttribute('data-cell')).toBe(column);
};
const editorOpen = (): HTMLElement | null => document.querySelector('[data-cell-editor]');
/** The open menu, named by its column alone (D-458): its label, never its button's name over it. */
const menuNamed = (name: string, cellEditor = true): HTMLElement => {
  const menu = must(document.querySelector<HTMLElement>('[role="menu"]'));
  expect(menu.getAttribute('aria-label')).toBe(name);
  expect(menu.hasAttribute('aria-labelledby')).toBe(false);
  expect(menu.hasAttribute('data-cell-editor')).toBe(cellEditor);
  return menu;
};
/** Each choice of the open menu: its words, whether it is chosen, the key said for it. */
const choicesOf = (
  menu: HTMLElement,
): readonly (readonly [string, string | null, string | null])[] =>
  within(menu)
    .getAllByRole('menuitemradio')
    .map((choice) => [
      spokenWords(choice),
      choice.getAttribute('aria-checked'),
      choice.getAttribute('aria-keyshortcuts'),
    ]);

describe('the status chosen in its cell', () => {
  test('Enter opens its menu; a digit chooses by place, sent against the item as the menu opened; the focus is back on the cell', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{Enter}');
    menuNamed('Status');
    expect(world.here()).not.toContain('item=');
    await press('2');
    expect(world.updated).toHaveLength(1);
    const [sent] = world.updated;
    expect(sent?.itemId).toBe(id(6));
    expect(Object.keys(sent?.request ?? {}).sort()).toEqual(['expectedUpdatedAt', 'status']);
    expect(sent?.request.expectedUpdatedAt).toBe(OPENED_AT);
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    expect(
      within(cellOf(rowOf(world, 'Raf montajı'), 'status')).getByText('In progress'),
    ).toBeDefined();
    // Taken: the cell fades from the editing fill (spec §7).
    await waitFor(() => {
      expect(cellOf(rowOf(world, 'Raf montajı'), 'status').hasAttribute('data-saved')).toBe(true);
    });
    await leave(world);
  });

  test('its menu goes with the edit, at once: the closing fade of the other menus is not waited for (#3124)', async () => {
    // The test DOM runs no animation: named here, a menu that waits for its end would stay.
    const motion = document.createElement('style');
    motion.textContent = '[role="menu"][data-state="closed"] { animation-name: pop-out; }';
    document.head.append(motion);
    try {
      const world = await open({ path: EVERY_FIELD });
      await ontoCell(rowOf(world, 'Raf montajı'), 'status');
      await press('{Enter}');
      menuNamed('Status');
      await press('2');
      expect(document.querySelector('[role="menu"]')).toBeNull();
      expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
      await leave(world);
    } finally {
      motion.remove();
    }
  });

  test('Escape closes it, sends nothing, and gives the cell its focus back', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{F2}');
    menuNamed('Status');
    await press('{Escape}');
    expect(editorOpen()).toBeNull();
    expect(world.updated).toEqual([]);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    await leave(world);
  });

  test('a click beside the pill opens it as the cell’s; the pill’s own press opens it as before, the focus back on the pill', async () => {
    const world = await open({ path: EVERY_FIELD });
    const cell = cellOf(rowOf(world, 'Raf montajı'), 'status');
    fireEvent.click(cell);
    await settle();
    expect(must(document.querySelector('[role="menu"]')).hasAttribute('data-cell-editor')).toBe(
      true,
    );
    await press('{Escape}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    const pill = within(cellOf(rowOf(world, 'Raf montajı'), 'status')).getByRole('button');
    await person().click(pill);
    await settle();
    // The pill's own is a cell's menu too: named by the column, not by the pill (#2025).
    menuNamed('Status', false);
    await press('{Escape}');
    expect(focused()).toBe(
      within(cellOf(rowOf(world, 'Raf montajı'), 'status')).getByRole('button'),
    );
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('opened again after a choice, it ticks the status chosen, not the one it was left on', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{Enter}');
    await press('2');
    await press('{Enter}');
    const ticked = within(menuNamed('Status'))
      .getAllByRole('menuitemradio')
      .filter((choice) => choice.getAttribute('aria-checked') === 'true')
      .map((choice) => choice.textContent);
    expect(ticked).toHaveLength(1);
    expect(ticked[0]).toContain('In progress');
    await press('{Escape}');
    await leave(world);
  });

  test('it opens on the status the item has, each choice saying its key; ↓ steps on from there (#2025)', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{Enter}');
    const menu = menuNamed('Status');
    const choices = choicesOf(menu);
    expect(choices.map(([, , key]) => key)).toEqual(choices.map((_, at) => String(at + 1)));
    const chosen = choices.findIndex(([, checked]) => checked === 'true');
    expect(choices[chosen]?.[0]).toBe('To do');
    expect(focused()?.getAttribute('aria-checked')).toBe('true');
    expect(focused()?.textContent).toContain('To do');
    await press('{ArrowDown}');
    expect(focused()?.textContent).toContain(must(choices[chosen + 1])[0]);
    await press('{Escape}');
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a letter in it stays in it: C opens no add line, and the menu keeps the focus', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{Enter}');
    await press('c');
    expect(document.querySelector('[placeholder="Add an item and press Enter"]')).toBeNull();
    expect(menuNamed('Status').contains(focused())).toBe(true);
    await press('{Escape}');
    await leave(world);
  });

  test('a digit on the cell itself, its menu closed, is still the row’s status by place', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('3');
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6) });
    expect(editorOpen()).toBeNull();
    await leave(world);
  });
});

describe('a choice the server refuses', () => {
  test('neither a status nor an assignee fades: the toast says it was refused, and the cell keeps no saved mark', async () => {
    const world = await open({ path: EVERY_FIELD, refuse: () => true });
    await ontoCell(rowOf(world, 'Raf montajı'), 'status');
    await press('{Enter}');
    await press('2');
    expect((await world.view.findAllByText(/That was refused/)).length).toBeGreaterThan(0);
    await settle();
    expect(cellOf(rowOf(world, 'Raf montajı'), 'status').hasAttribute('data-saved')).toBe(false);
    await clearToasts();
    await ontoCell(rowOf(world, 'Raf montajı'), 'assignee');
    await press('{Enter}');
    await press('{Enter}');
    expect(world.updated).toHaveLength(2);
    expect((await world.view.findAllByText(/That was refused/)).length).toBeGreaterThan(0);
    await settle();
    expect(cellOf(rowOf(world, 'Raf montajı'), 'assignee').hasAttribute('data-saved')).toBe(false);
    await leave(world);
  });
});

describe('the priority chosen in its cell', () => {
  test('Enter opens its menu; 2 is High, never the row’s second status; said with Undo; the focus is back on the cell', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'priority');
    await press('{Enter}');
    menuNamed('Priority');
    await press('2');
    // One change, the priority alone: the row's 2 (In progress) is not sent with it.
    expect(world.updated).toEqual([
      { itemId: id(6), request: { priority: 'high', expectedUpdatedAt: OPENED_AT } },
    ]);
    expect(within(cellOf(rowOf(world, 'Raf montajı'), 'status')).getByText('To do')).toBeDefined();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'priority'));
    expect(await world.view.findByText('Priority of IZM-6 set to High')).toBeDefined();
    await leave(world);
  });

  test('↓ and Enter choose as a digit does; Escape closes it, sends nothing, and gives the cell its focus back', async () => {
    const world = await open({ path: EVERY_FIELD });
    const cell = (): HTMLElement => cellOf(rowOf(world, 'Raf montajı'), 'priority');
    await ontoCell(rowOf(world, 'Raf montajı'), 'priority');
    await press('{Enter}');
    const menu = menuNamed('Priority');
    // It opens on the priority the item has, not on its card (#2025), each choice saying its key.
    const choices = choicesOf(menu);
    expect(choices.map(([, , key]) => key)).toEqual(['1', '2', '3', '4', '0']);
    const chosen = must(choices.find(([, checked]) => checked === 'true'));
    expect(focused()?.getAttribute('aria-checked')).toBe('true');
    expect(focused()?.textContent).toContain(chosen[0]);
    await press('{Escape}');
    expect(editorOpen()).toBeNull();
    expect(world.updated).toEqual([]);
    expect(focused()).toBe(cell());
    await press('{Enter}');
    await press('{ArrowDown}');
    await press('{Enter}');
    expect(editorOpen()).toBeNull();
    expect(world.updated).toHaveLength(1);
    expect(Object.keys(world.updated[0]?.request ?? {}).sort()).toEqual([
      'expectedUpdatedAt',
      'priority',
    ]);
    expect(focused()).toBe(cell());
    await leave(world);
  });

  test('a write that lands while it is open refuses the choice: it is sent against the item as the menu opened (#1980)', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'priority');
    await press('{Enter}');
    // Their write lands over the live channel while the menu is open.
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(6) ? { ...each, updatedAt: '2026-12-01T08:00:00.000Z' } : each,
      ),
    );
    await press('4');
    expect(world.updated).toEqual([
      { itemId: id(6), request: { priority: 'low', expectedUpdatedAt: OPENED_AT } },
    ]);
    await leave(world);
  });
});

describe('the assignee chosen in its cell', () => {
  test('its search has the focus: I is typed there, never Assign to me; Assign to me is first and Nobody last', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'assignee');
    await press('{Enter}');
    const search = must(focused());
    expect(search.getAttribute('role')).toBe('combobox');
    expect(search.getAttribute('aria-label')).toBe('Assignee of IZM-6');
    const options = within(must(document.querySelector<HTMLElement>('[role="listbox"]')))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options[0]).toBe('Assign to me');
    expect(options.at(-1)).toBe('Nobody');
    await press('i');
    expect((search as HTMLInputElement).value).toBe('i');
    expect(world.updated).toEqual([]);
    await press('{Escape}');
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'assignee'));
    await press('{Enter}');
    await press('{Enter}');
    expect(world.updated).toEqual([
      { itemId: id(6), request: { assigneeId: IDS.me, expectedUpdatedAt: OPENED_AT } },
    ]);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'assignee'));
    await waitFor(() => {
      expect(cellOf(rowOf(world, 'Raf montajı'), 'assignee').hasAttribute('data-saved')).toBe(true);
    });
    await leave(world);
  });

  test('one who left still holding it is named, a former member, and is no choice', async () => {
    const items = ITEMS.map((each) =>
      each.id === id(6) ? { ...each, assigneeId: 'gone-user' } : each,
    );
    const world = await open({ path: EVERY_FIELD, items });
    await ontoCell(rowOf(world, 'Raf montajı'), 'assignee');
    await press('{Enter}');
    const options = within(
      must(document.querySelector<HTMLElement>('[role="listbox"]')),
    ).getAllByRole('option');
    expect(options.at(-1)?.textContent).toBe('Nobody');
    await press('{Escape}');
    await leave(world);
  });
});

describe('a day chosen in its cell', () => {
  test('D on the row opens the due date’s picker in its cell, not the panel; Escape sends nothing and the cell has the focus', async () => {
    const world = await open({ path: EVERY_FIELD });
    act(() => {
      rowOf(world, 'Raf montajı').focus();
    });
    await press('d');
    expect(world.here()).not.toContain('item=');
    const picker = must(editorOpen());
    expect(picker.getAttribute('aria-label')).toBe('Due date of IZM-6');
    expect(focused()?.getAttribute('data-day')).toBe('2026-11-20');
    await press('{Escape}');
    expect(editorOpen()).toBeNull();
    expect(world.updated).toEqual([]);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'due'));
    await leave(world);
  });

  test('a day picked with the keys is sent against the item as the picker opened, and said', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'due');
    await press('{Enter}');
    await press('{ArrowRight}');
    await press('{Enter}');
    expect(world.updated).toEqual([
      { itemId: id(6), request: { dueOn: '2026-11-21', expectedUpdatedAt: OPENED_AT } },
    ]);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'due'));
    expect(await world.view.findByText(/^Due date of IZM-6 set to /)).toBeDefined();
    await leave(world);
  });

  test('a due date before the start is off: picked, it is refused with its reason, and nothing is sent', async () => {
    const items = ITEMS.map((each) =>
      each.id === id(6) ? { ...each, startsOn: '2026-11-18' } : each,
    );
    const world = await open({ path: EVERY_FIELD, items });
    await ontoCell(rowOf(world, 'Raf montajı'), 'due');
    await press('{Enter}');
    expect(
      must(document.querySelector('[data-day="2026-11-17"]')).getAttribute('aria-disabled'),
    ).toBe('true');
    await press('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    await press('{Enter}');
    expect(world.updated).toEqual([]);
    expect(must(editorOpen()).textContent).toContain(
      'Starts Nov 18: days before it can’t be chosen',
    );
    await press('{Escape}');
    await leave(world);
  });

  test('the start’s picker keeps it no later than the due date', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'start');
    await press('{Enter}');
    expect(must(editorOpen()).getAttribute('aria-label')).toBe('Start of IZM-6');
    expect(
      must(document.querySelector('[data-day="2026-11-21"]')).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(document.querySelector('[data-day="2026-11-20"]')?.hasAttribute('aria-disabled')).toBe(
      false,
    );
    await press('{Escape}');
    await leave(world);
  });
});

describe('Tab from a typed editor', () => {
  test('lands on the next cell chosen from without opening it; Enter there opens it', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'title');
    await press('{F2}');
    await press('{Tab}');
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    await press('{Enter}');
    menuNamed('Status');
    await press('{Escape}');
    await leave(world);
  });
});

describe('Tab from a menu or the person picker', () => {
  test('closes it, sends nothing, and walks to the next cell or back to the one before, unopened', async () => {
    const world = await open({ path: EVERY_FIELD });
    await ontoCell(rowOf(world, 'Raf montajı'), 'assignee');
    await press('{Enter}');
    expect(editorOpen()).not.toBeNull();
    await press('{Tab}');
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'start'));
    await ontoCell(rowOf(world, 'Raf montajı'), 'assignee');
    await press('{Enter}');
    await press('{Shift>}{Tab}{/Shift}');
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    await ontoCell(rowOf(world, 'Raf montajı'), 'priority');
    await press('{Enter}');
    menuNamed('Priority');
    await press('{Shift>}{Tab}{/Shift}');
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'due'));
    expect(world.updated).toEqual([]);
    await leave(world);
  });
});

describe('the labels chosen in their cell (D-439)', () => {
  const ACIL = { id: id(700), name: 'Acil', tone: 'red' } as const;
  const LABELLED = '?cols=status,labels';
  /** The project's snapshot with its labels, and the makes the picker asked for. */
  const labelled = (
    createLabel: (name: string, labelId: string) => Promise<ProjectLabel>,
  ): { readonly over: Partial<Api>; readonly asked: { id: string; name: string }[] } => {
    const asked: { id: string; name: string }[] = [];
    return {
      asked,
      over: {
        projectSnapshot: () =>
          Promise.resolve({ projectId: PROJECT_ID, items: [...ITEMS], labels: [ACIL] }),
        createLabel: (_workspace, _project, request): Promise<ProjectLabel> => {
          asked.push({ id: request.id, name: request.name });
          return createLabel(request.name, request.id);
        },
      },
    };
  };

  test('a label made by its name is the project’s, ticked, and saved once with the item’s list, against the item as it opened', async () => {
    const { over, asked } = labelled((name, labelId) =>
      Promise.resolve({ id: labelId, name, tone: 'neutral' }),
    );
    const world = await open({ path: LABELLED, over });
    await ontoCell(rowOf(world, 'Raf montajı'), 'labels');
    await press('{Enter}');
    await press('  Şantiye {Enter}');
    expect(asked.map((each) => each.name)).toEqual(['Şantiye']);
    await press('{Control>}{Enter}{/Control}');
    expect(world.updated).toHaveLength(1);
    expect(world.updated[0]?.request).toEqual({
      labelIds: [must(asked[0]).id],
      expectedUpdatedAt: OPENED_AT,
    });
    expect(editorOpen()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'labels'));
    // Said with its name (the fake server keeps no labels, so the row is read back as it was).
    expect(within(document.body).getByText('Labels of IZM-6 set to Şantiye')).toBeDefined();
    await leave(world);
  });

  test('a make the network lost is said, and asked again with the same id; a name taken is said; nothing is saved', async () => {
    let turn = 0;
    const { over, asked } = labelled((name) => {
      turn += 1;
      return Promise.reject(
        turn === 1
          ? new ApiError(0, 'NETWORK', 'No answer.')
          : new ApiError(409, 'LABEL_NAME_TAKEN', `${name} is taken.`),
      );
    });
    const world = await open({ path: LABELLED, over });
    await ontoCell(rowOf(world, 'Raf montajı'), 'labels');
    await press('{Enter}');
    await press('Depo{Enter}');
    const said = (): string | null => within(document.body).getByRole('alert').textContent;
    expect(said()).toBe('Couldn’t create the label. Check your connection.');
    await press('{Enter}');
    expect(asked).toHaveLength(2);
    expect(asked[1]?.id).toBe(asked[0]?.id);
    expect(said()).toBe('A label named “Depo” already exists');
    await press('{Escape}');
    expect(world.updated).toEqual([]);
    await leave(world);
  });
});

describe('a person who may not change items', () => {
  test('opens no cell’s menu or picker: the cells say they are read-only, and Enter opens the item', async () => {
    const world = await open({ path: EVERY_FIELD, guest: true });
    const row = rowOf(world, 'Raf montajı');
    for (const column of ['status', 'assignee', 'start', 'due', 'priority'])
      expect(cellOf(row, column).getAttribute('aria-readonly')).toBe('true');
    await ontoCell(row, 'priority');
    await press('{Enter}');
    expect(editorOpen()).toBeNull();
    expect(world.here()).toContain(`item=${id(6)}`);
    await leave(world);
  });
});
