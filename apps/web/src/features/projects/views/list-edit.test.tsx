/**
 * The List's cells edited in place (D-448) on the project's screen: F2, Enter or a double click edits a title, a click the
 * estimate; Enter, Tab and a press outside save (D-549), Escape puts it back, the focus comes back to the cell; Tab walks the cells this person edits
 * across rows; an edit that never reached the server comes back with Try again; and a person who may not change items edits none.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { pressedPart } from '../../../testing/pressed-part';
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
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const WITH_ESTIMATE = '?cols=status,assignee,due,priority,estimate';

const cellOf = (row: HTMLElement, column: string): HTMLElement =>
  must(row.querySelector<HTMLElement>(`[data-cell="${column}"]`));
const focused = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;
const focusOn = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};
const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};
/** Into a leaf row's Item cell by the keys, as a person comes to it: the row, then → (D-446). */
const ontoTitle = async (row: HTMLElement): Promise<void> => {
  focusOn(row);
  await press('{ArrowRight}');
  expect(focused()?.getAttribute('data-cell')).toBe('title');
};
const field = (name: string): HTMLInputElement => {
  const input = focused();
  if (!(input instanceof HTMLInputElement)) throw new Error('no field has the focus');
  expect(input.getAttribute('aria-label') ?? input.labels?.[0]?.textContent).toBe(name);
  return input;
};
/** Types into the field that has the focus, its words chosen first, as the editor opens them. */
const typeOver = async (words: string): Promise<void> => {
  await person().keyboard(words);
  await settle();
};

describe('a title edited in place', () => {
  test('F2 on Item opens it, its words chosen; Enter saves, says it with Undo, and gives the cell its focus back', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    const input = field('Title of IZM-6');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'Raf montajı'.length]);
    expect(world.here()).not.toContain('item=');
    await typeOver('Raf montajı — İzmir');
    await press('{Enter}');
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { title: 'Raf montajı — İzmir' },
    });
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı — İzmir'), 'title'));
    const said = await world.view.findByText('Title of IZM-6 set to “Raf montajı — İzmir”');
    // Taken: the cell fades from the editing fill (spec §7).
    expect(cellOf(rowOf(world, 'Raf montajı — İzmir'), 'title').hasAttribute('data-saved')).toBe(
      true,
    );
    await person().click(
      within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
        name: 'Undo',
      }),
    );
    await waitFor(() => {
      expect(world.updated.at(-1)).toMatchObject({
        itemId: id(6),
        request: { title: 'Raf montajı' },
      });
    });
    await leave(world);
  });

  test('changed by somebody else since, Undo leaves their title and says why; a change of another field is no hindrance', async () => {
    const world = await open();
    const undo = async (): Promise<void> => {
      await person().click(world.view.getByRole('button', { name: 'Undo' }));
      await settle();
    };
    const rename = async (from: string, to: string): Promise<void> => {
      await ontoTitle(rowOf(world, from));
      await press('{F2}');
      await typeOver(to);
      await press('{Enter}');
    };
    const theyChange = (over: Partial<SnapshotItem>, updatedAt: string): Promise<void> =>
      world.elsewhere((items) =>
        items.map((each) => (each.id === id(6) ? { ...each, ...over, updatedAt } : each)),
      );
    await rename('Raf montajı', 'Benim');
    await theyChange({ title: 'Onların' }, '2026-12-02T09:00:00.000Z');
    await undo();
    expect(world.updated).toHaveLength(1);
    expect(rowOf(world, 'Onların')).toBeDefined();
    expect(world.view.getByText('IZM-6 was not put back: it changed meanwhile')).toBeDefined();
    await clearToasts();
    await rename('Onların', 'Yine benim');
    await theyChange({ priority: 'high' }, '2026-12-03T09:00:00.000Z');
    await undo();
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { title: 'Onların', expectedUpdatedAt: '2026-12-03T09:00:00.000Z' },
    });
    await leave(world);
  });

  test('its keys’ hint is drawn inside the page’s main, as the List is: nothing of it outside a landmark', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    const hint = must(
      document.getElementById(must(field('Title of IZM-6').getAttribute('aria-describedby'))),
    );
    expect(world.main().contains(hint)).toBe(true);
    await press('{Escape}');
    await leave(world);
  });

  test('Enter on the row opens the item; a double click on the title edits it', async () => {
    const world = await open();
    const row = rowOf(world, 'Raf montajı');
    fireEvent.doubleClick(within(row).getByText('Raf montajı'));
    await settle();
    field('Title of IZM-6');
    await press('{Escape}');
    focusOn(rowOf(world, 'Raf montajı'));
    await press('{Enter}');
    expect(world.here()).toContain(`item=${id(6)}`);
    await leave(world);
  });

  test('Escape and Shift+Escape put the title back and send nothing', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await typeOver('Başka');
    await press('{Escape}');
    expect(world.updated).toEqual([]);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'title'));
    await press('{F2}');
    await typeOver('Başka');
    await press('{Shift>}{Escape}{/Shift}');
    expect(world.updated).toEqual([]);
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    await leave(world);
  });

  test('emptied, Enter keeps it open and says why; leaving it then puts the title back and says it was not saved', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await press('{Backspace}');
    await press('{Enter}');
    const input = field('Title of IZM-6');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(await world.view.findByRole('alert')).toBeDefined();
    act(() => {
      input.blur();
    });
    await settle();
    expect(world.updated).toEqual([]);
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    expect(await world.view.findByText('Title of IZM-6 not saved')).toBeDefined();
    await leave(world);
  });

  test('a key typed in it is its own: Space does not choose the row; Alt+↓ is the page’s, never a move of the row', async () => {
    const world = await open();
    // Its words are in the field while it is edited: the row is found before.
    const row = rowOf(world, 'Kira sözleşmesi');
    await ontoTitle(row);
    await press('{F2}');
    await press(' ');
    expect(row.getAttribute('aria-selected')).not.toBe('true');
    await press('{Escape}');
    await press('{F2}');
    await press('{Alt>}{ArrowDown}{/Alt}');
    expect(world.updated.some((each) => each.request.after !== undefined)).toBe(false);
    await leave(world);
  });

  test('a press in its field is the field’s: a click, a double click or a right click opens nothing and ends nothing', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    const input = field('Title of IZM-6');
    await person().pointer({ keys: '[MouseLeft]', target: input });
    fireEvent.click(input);
    fireEvent.doubleClick(input);
    fireEvent.contextMenu(input);
    await settle();
    expect(world.here()).not.toContain('item=');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(focused()).toBe(input);
    expect(world.updated).toEqual([]);
    await press('{Escape}');
    await leave(world);
  });

  test('in a List sorted by title, a renamed row that moves keeps the focus on its own cell', async () => {
    const world = await open({ path: '?sort=title' });
    const row = rowOf(world, 'Kira sözleşmesi');
    const itemId = row.getAttribute('data-item-id');
    await ontoTitle(row);
    await press('{F2}');
    await typeOver('Zeytinlik kirası');
    await press('{Enter}');
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(3),
      request: { title: 'Zeytinlik kirası' },
    });
    const moved = rowOf(world, 'Zeytinlik kirası');
    expect(moved.getAttribute('data-item-id')).toBe(itemId);
    expect(focused()).toBe(cellOf(moved, 'title'));
    await leave(world);
  });

  test('left with only spaces, it says so as it is typed, and nothing is sent', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await typeOver('   ');
    expect(
      world.view.getByText('This title is only spaces. Write something people can see.'),
    ).toBeDefined();
    await press('{Escape}');
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('taken away with an edit, it is saved', async () => {
    const world = await open();
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await typeOver('Raf montajı bitti');
    world.view.unmount();
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { title: 'Raf montajı bitti' },
    });
    await clearToasts();
  });
});

describe('an estimate edited in place', () => {
  test('a click opens it under the cell; words it cannot read are said on Enter; h:mm is saved in minutes', async () => {
    const world = await open({ path: WITH_ESTIMATE });
    await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
    await settle();
    field('Estimate of IZM-6');
    expect(world.here()).not.toContain('item=');
    await typeOver('2d');
    await press('{Enter}');
    expect(document.querySelector('[data-cell-editor] [role="alert"]')?.textContent).toBeTruthy();
    expect(world.updated).toEqual([]);
    const input = field('Estimate of IZM-6');
    act(() => {
      input.select();
    });
    await typeOver('1:30');
    await press('{Enter}');
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { estimateMinutes: 90 } });
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
    expect(await world.view.findByText('Estimate of IZM-6 set to 1h 30m')).toBeDefined();
    await leave(world);
  });

  test('a press outside saves it, by either button, whether or not its field was pressed first (#3025)', async () => {
    for (const pressedFirst of [false, true])
      for (const button of ['[MouseLeft]', '[MouseRight]']) {
        const world = await open({ path: WITH_ESTIMATE });
        await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
        await settle();
        if (pressedFirst) await person().click(field('Estimate of IZM-6'));
        await typeOver('4h');
        // The page's own ground: it takes no focus, so nothing but the press tells the card.
        await person().pointer({ keys: button, target: document.body });
        await settle();
        expect(document.querySelector('[data-cell-editor]')).toBeNull();
        expect(world.updated.map((each) => each.request.estimateMinutes)).toEqual([240]);
        await leave(world);
        await clearToasts();
      }
  });

  test('Escape puts it back, whether or not its field was pressed first', async () => {
    for (const pressedFirst of [false, true]) {
      const world = await open({ path: WITH_ESTIMATE });
      await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
      await settle();
      if (pressedFirst) await person().click(field('Estimate of IZM-6'));
      await typeOver('4h');
      await press('{Escape}');
      expect(document.querySelector('[data-cell-editor]')).toBeNull();
      expect(world.updated).toEqual([]);
      expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
      await leave(world);
    }
  });

  test('one that cannot be read, left by a press outside, is put back and said not to be saved', async () => {
    const world = await open({ path: WITH_ESTIMATE });
    await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
    await settle();
    await typeOver('2d');
    await person().click(world.main());
    await settle();
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    expect(world.updated).toEqual([]);
    expect(await world.view.findByText('Estimate of IZM-6 not saved')).toBeDefined();
    await leave(world);
  });

  test('a press on a part that stops it, or that takes the screen away, saves it once as any press outside does', async () => {
    const world = await open({ path: WITH_ESTIMATE });
    const estimate = (): HTMLElement => cellOf(rowOf(world, 'Raf montajı'), 'estimate');
    await person().click(estimate());
    await settle();
    await typeOver('4h');
    const stubborn = pressedPart(undefined, { stubborn: true });
    await person().click(stubborn);
    stubborn.remove();
    await settle();
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    expect(world.updated.map((each) => each.request.estimateMinutes)).toEqual([240]);
    await person().click(estimate());
    await settle();
    await typeOver('5h');
    const leaving = pressedPart(() => {
      world.view.unmount();
    });
    await person().click(leaving);
    leaving.remove();
    await settle();
    expect(world.updated.map((each) => each.request.estimateMinutes)).toEqual([240, 300]);
    await leave(world);
  });

  test('the focus taken from it without a press (what a page chord opens) saves it, as the title does', async () => {
    const world = await open({ path: WITH_ESTIMATE });
    await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
    await settle();
    await typeOver('4h');
    focusOn(rowOf(world, 'Kira sözleşmesi'));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { estimateMinutes: 240 },
    });
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    await leave(world);
  });

  test('untouched, Enter sends nothing: a zero shown is not the empty field that clears', async () => {
    const items = ITEMS.map((each) => (each.id === id(6) ? { ...each, estimateMinutes: 0 } : each));
    const world = await open({ path: WITH_ESTIMATE, items });
    await person().click(cellOf(rowOf(world, 'Raf montajı'), 'estimate'));
    await settle();
    field('Estimate of IZM-6');
    await press('{Enter}');
    expect(world.updated).toEqual([]);
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    await leave(world);
  });
});

describe('Tab from an editor', () => {
  test('saves and opens the next cell typed into, on the next item’s row past the row’s end; Shift+Tab comes back', async () => {
    // Only the typed columns shown: a cell chosen from between them takes the focus unopened (`list-choice-edit.test.tsx`).
    const world = await open({ path: '?cols=estimate' });
    await ontoTitle(rowOf(world, 'Kira sözleşmesi'));
    await press('{F2}');
    await typeOver('Kira');
    await press('{Tab}');
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(3), request: { title: 'Kira' } });
    field('Estimate of IZM-3');
    await press('{Tab}');
    field('Title of IZM-4');
    await press('{Shift>}{Tab}{/Shift}');
    field('Estimate of IZM-3');
    await press('{Escape}');
    expect(focused()).toBe(cellOf(rowOf(world, 'Kira'), 'estimate'));
    await leave(world);
  });
});

describe('an edit that never reached the server', () => {
  test('puts the cell back and says so with Try again, which sends it again', async () => {
    let reachable = false;
    const world = await open({
      path: WITH_ESTIMATE,
      refuse: () => (reachable ? false : new ApiError(0, 'NETWORK', 'offline')),
    });
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await typeOver('Raf montajı yeni');
    await press('{Enter}');
    const said = await world.view.findByText(
      'Couldn’t save the title of IZM-6. Check your connection.',
    );
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    // Said once, in the toast: not again beside the row.
    expect(within(rowOf(world, 'Raf montajı')).queryByText(/connection/)).toBeNull();
    // Not taken: no fade.
    expect(cellOf(rowOf(world, 'Raf montajı'), 'title').hasAttribute('data-saved')).toBe(false);
    reachable = true;
    await person().click(
      within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
        name: 'Try again',
      }),
    );
    await settle();
    expect(world.updated).toHaveLength(2);
    expect(await world.view.findByText('Raf montajı yeni')).toBeDefined();
    await leave(world);
  });
});

describe('an edit made while somebody else’s write to the same item landed (#1980)', () => {
  const THEIR_TIME = '2026-12-01T08:00:00.000Z';

  test('is sent against the item as the editor opened, refused as stale, and theirs is kept, not overwritten', async () => {
    let serverTime: string | null = null;
    const world = await open({
      refuse: (_itemId, request) =>
        serverTime !== null && request.expectedUpdatedAt !== serverTime
          ? new ApiError(409, 'WORK_ITEM_CHANGED', 'changed')
          : false,
    });
    const openedAt = must(ITEMS.find((each) => each.id === id(6))).updatedAt;
    await ontoTitle(rowOf(world, 'Raf montajı'));
    await press('{F2}');
    await typeOver('Benim başlığım');
    // Their write lands over the live channel while the field is open.
    serverTime = THEIR_TIME;
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(6) ? { ...each, title: 'Onun başlığı', updatedAt: THEIR_TIME } : each,
      ),
    );
    await press('{Enter}');
    expect(world.updated).toEqual([
      { itemId: id(6), request: { title: 'Benim başlığım', expectedUpdatedAt: openedAt } },
    ]);
    expect(rowOf(world, 'Onun başlığı')).toBeDefined();
    expect(within(world.main()).queryByText('Benim başlığım')).toBeNull();
    await leave(world);
  });
});

describe('a person who may not change items', () => {
  test('edits no cell: they say they are read-only, F2 opens the item, a click on the estimate too', async () => {
    const world = await open({ path: WITH_ESTIMATE, guest: true });
    const row = rowOf(world, 'Raf montajı');
    expect(cellOf(row, 'title').getAttribute('aria-readonly')).toBe('true');
    expect(cellOf(row, 'estimate').hasAttribute('data-edits')).toBe(false);
    expect(row.querySelector('[data-drag-handle]')).toBeNull();
    await ontoTitle(row);
    await press('{F2}');
    expect(document.querySelector('[data-cell-editor]')).toBeNull();
    expect(world.here()).toContain(`item=${id(6)}`);
    await leave(world);
  });
});
