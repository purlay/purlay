/**
 * The single keys on a project's screen (design §6.34, G1.3): I, D and C on the focused row or card or in the open panel, a
 * number on a List row as on a card, J and K walking the items in the panel; none while typing or for a guest.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { IDS } from '../../testing/fixtures';
import { installDom } from '../../testing/dom';
import { holdDay } from '../../testing/hold-day';
import { person } from '../../testing/user';
import {
  DOING,
  ITEMS,
  clearToasts,
  id,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

/** The day the Timeline and the Calendar open on. */
const TODAY = '2026-11-18';
holdDay(TODAY);

afterEach(async () => {
  await clearToasts();
});

const focusRow = (world: World, title: string): void => {
  act(() => {
    rowOf(world, title).focus();
  });
};

describe('a single key on a project’s screen', () => {
  test('I assigns the focused row’s item to me; D opens its due date’s day picker in its cell (D-448)', async () => {
    const world = await open();
    focusRow(world, 'Raf montajı');
    await person().keyboard('i');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { assigneeId: IDS.me } });
    focusRow(world, 'Raf montajı');
    await person().keyboard('d');
    await settle();
    expect(world.here()).not.toContain('item=');
    // The day picker opens over the cell, the focus on the grid's day.
    expect(document.activeElement?.closest('[data-cell-editor] [role="grid"]')).not.toBeNull();
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('D on a row of a List with no Due column opens the item with its day picker open', async () => {
    const world = await open({ path: '?cols=status,assignee,priority' });
    focusRow(world, 'Raf montajı');
    await person().keyboard('d');
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    // The day picker opens over the panel, the focus on the grid's day.
    expect(document.activeElement?.closest('[role="grid"]')).not.toBeNull();
    await leave(world);
  });

  test('I says it took the item, with Undo, which gives it back to whom it was (r3 S4)', async () => {
    const world = await open({
      items: ITEMS.map((each) => (each.id === id(6) ? { ...each, assigneeId: IDS.alice } : each)),
    });
    focusRow(world, 'Raf montajı');
    await person().keyboard('i');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { assigneeId: IDS.me } });
    const undo = await world.view.findByRole('button', { name: 'Undo' });
    expect(undo.parentElement?.textContent).toContain('Assigned IZM-6 to you');
    await person().click(undo);
    await settle();
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { assigneeId: IDS.alice },
    });
    await leave(world);
  });

  test('C opens the add line, in the current stage', async () => {
    const world = await open();
    focusRow(world, 'Raf montajı');
    await person().keyboard('c');
    await settle();
    expect(document.activeElement?.getAttribute('placeholder')).toBe('Add an item and press Enter');
    expect(world.main().textContent).toContain('In “Hazırlık”');
    await leave(world);
  });

  test('a number on a List row sets its status, as on a card, and says so with Undo', async () => {
    const world = await open();
    focusRow(world, 'Raf montajı');
    await person().keyboard('2');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: DOING } });
    const undo = await world.view.findByRole('button', { name: 'Undo' });
    expect(undo.parentElement?.textContent).toContain('Moved IZM-6 to In progress');
    await person().click(undo);
    await settle();
    expect(world.updated.at(-1)?.itemId).toBe(id(6));
    expect(world.updated.at(-1)?.request.status).not.toBe(DOING);
    await leave(world);
  });

  const placed = (world: World, itemId: string): HTMLElement =>
    must(world.main().querySelector<HTMLElement>(`[data-item-id="${itemId}"]`));

  test('a number sets the status of a Timeline row and of a Calendar chip, as on a List row', async () => {
    for (const view of ['timeline', 'calendar']) {
      const world = await open({
        path: `?view=${view}`,
        items: ITEMS.map((each) =>
          each.id === id(6) ? { ...each, startsOn: null, dueOn: TODAY } : each,
        ),
      });
      act(() => {
        placed(world, id(6)).focus();
      });
      await person().keyboard('2');
      await settle();
      expect([view, world.updated.length]).toEqual([view, 1]);
      expect(world.updated[0]).toMatchObject({ itemId: id(6), request: { status: DOING } });
      const undo = await world.view.findByRole('button', { name: 'Undo' });
      expect(undo.parentElement?.textContent).toContain('Moved IZM-6 to In progress');
      // The status it has already is not sent again.
      act(() => {
        placed(world, id(6)).focus();
      });
      await person().keyboard('2');
      await settle();
      expect(world.updated).toHaveLength(1);
      await clearToasts();
      await leave(world);
    }
  });

  test('a stage’s Timeline row takes no number, as its heading in the List takes none', async () => {
    const world = await open({ path: '?view=timeline' });
    act(() => {
      placed(world, id(1)).focus();
    });
    await person().keyboard('2');
    await settle();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('J and K open the next and the previous item while the panel is open', async () => {
    const world = await open({ path: `?item=${id(3)}` });
    await person().keyboard('j');
    await settle();
    expect(world.here()).toContain(`item=${id(4)}`);
    await person().keyboard('k');
    await settle();
    expect(world.here()).toContain(`item=${id(3)}`);
    await leave(world);
  });

  test('the panel’s ↑ and ↓ before Close open the previous and the next item, as K and J do, and stop at the ends (addendum Q7)', async () => {
    const world = await open({ path: `?item=${id(3)}` });
    const panel = (): HTMLElement => {
      const found = document.querySelector<HTMLElement>('[data-item-panel]');
      if (found === null) throw new Error('no panel');
      return found;
    };
    await person().click(within(panel()).getByRole('button', { name: /^Next item/ }));
    await settle();
    expect(world.here()).toContain(`item=${id(4)}`);
    await person().click(within(panel()).getByRole('button', { name: /^Previous item/ }));
    await settle();
    expect(world.here()).toContain(`item=${id(3)}`);
    // Up to the first line: Previous is disabled there.
    for (let step = 0; step < 10; step++) {
      const previous = within(panel()).getByRole<HTMLButtonElement>('button', {
        name: /^Previous item/,
      });
      if (previous.disabled) break;
      await person().click(previous);
      await settle();
    }
    expect(
      within(panel()).getByRole<HTMLButtonElement>('button', { name: /^Previous item/ }).disabled,
    ).toBe(true);
    await leave(world);
  });

  test('C pressed in the panel beside the page opens the add line, but not under the panel that covers a phone’s page', async () => {
    const ADD_LINE = 'Add an item and press Enter';
    const nextItem = (): HTMLElement => {
      const panel = document.querySelector<HTMLElement>('[data-item-panel]');
      if (panel === null) throw new Error('no panel');
      return within(panel).getByRole('button', { name: /^Next item/ });
    };

    const beside = await open({ path: `?item=${id(3)}` });
    act(() => {
      nextItem().focus();
    });
    await person().keyboard('c');
    await settle();
    expect(document.activeElement?.getAttribute('placeholder')).toBe(ADD_LINE);
    await leave(beside);

    const real = window.matchMedia.bind(window);
    document.documentElement.style.setProperty('--size-phone', '720px');
    window.matchMedia = (query: string): MediaQueryList =>
      query === '(width < 720px)'
        ? ({
            media: query,
            matches: true,
            addEventListener: (): void => undefined,
            removeEventListener: (): void => undefined,
          } as unknown as MediaQueryList)
        : real(query);
    try {
      const covering = await open({ path: `?item=${id(3)}` });
      expect(document.querySelector('[data-item-panel][aria-modal="true"]')).not.toBeNull();
      act(() => {
        nextItem().focus();
      });
      await person().keyboard('c');
      await settle();
      expect(document.querySelector(`[placeholder="${ADD_LINE}"]`)).toBeNull();
      await leave(covering);
    } finally {
      window.matchMedia = real;
      document.documentElement.style.removeProperty('--size-phone');
    }
  });

  test('no key fires while typing in a field: the search keeps its c, i and d', async () => {
    const world = await open();
    const search = within(world.main()).getByRole('searchbox');
    await person().click(search);
    await person().keyboard('cid');
    await settle();
    expect((search as HTMLInputElement).value).toBe('cid');
    expect(world.updated).toEqual([]);
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });

  test('a guest’s keys change nothing and make nothing', async () => {
    const world = await open({ guest: true });
    focusRow(world, 'Raf montajı');
    await person().keyboard('i2c');
    await settle();
    expect(world.updated).toEqual([]);
    expect(document.activeElement?.tagName).not.toBe('INPUT');
    await leave(world);
  });
});
