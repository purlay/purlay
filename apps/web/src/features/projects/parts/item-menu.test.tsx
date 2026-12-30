/**
 * An item's one menu (design §6.34, G1.2) on a project's screen: the same entries in the same order on a List row, a Board card
 * and the panel; what the person may not do absent; Change due date and Add sub-item opening the panel on them; Move to stage…
 * over the stages in the plan's order, said with the stage's words and Undo; a card's Delete asking first.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { spokenWords } from '../../../testing/spoken-words';
import {
  ITEMS,
  STAGE,
  TASK,
  clearToasts,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

import { onPhone } from '../testing/idea-screen-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

/** The names of the open menu's entries, in order, without the keys drawn at their ends. */
const entries = async (world: World): Promise<string[]> => {
  const menu = await world.view.findByRole('menu');
  return [...menu.querySelectorAll('[role^="menuitem"]')].map(spokenWords);
};

// Named with the item's key, as a card's is (r3 S15): a list of rows' buttons all named "More" says nothing apart.
const rowMore = (world: World, title: string): HTMLElement =>
  within(within(rowOf(world, title)).getByRole('group', { name: 'Quick actions' })).getByRole(
    'button',
    { name: /^More for IZM-\d+$/ },
  );

// Waited for: the panel is its own chunk (`lazy` in project-screen.tsx), which a loaded runner may not have by the time `open`
// settles, so the panel can be drawn turns later.
const panelOf = (world: World): Promise<HTMLElement> =>
  waitFor(() => {
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    return panel;
  });

const SHARED = [
  'Assign to me',
  'Change due date',
  'Copy',
  'Duplicate',
  'Repeat…',
  'Remind me…',
  'Save as a template…',
  'Add sub-item',
  'Move to stage…',
  'Move up',
  'Move down',
  'Delete',
];

describe('one item menu', () => {
  test('a row, a card and the panel offer the same entries in the same order, Open where the item is not open already', async () => {
    const world = await open();
    await person().click(rowMore(world, 'Raf montajı'));
    expect(await entries(world)).toEqual(['Open', ...SHARED]);
    await leave(world);

    const board = await open({ path: '?view=board' });
    await person().click(board.view.getByRole('button', { name: /^More for IZM-6/ }));
    const card = await entries(board);
    // The card keeps its statuses after the shared entries (how touch moves it), and Delete stays last (r3 S5).
    expect(card).toEqual([
      'Open',
      ...SHARED.slice(0, -1),
      'To do',
      'In progress',
      'Done',
      'Delete',
    ]);
    await leave(board);

    const panel = await open({ path: `?item=${id(6)}` });
    await person().click(within(await panelOf(panel)).getByRole('button', { name: 'More' }));
    const inPanel = await entries(panel);
    expect(inPanel.slice(0, SHARED.length - 1)).toEqual(SHARED.slice(0, -1));
    expect(inPanel.at(-1)).toBe('Delete');
    await leave(panel);
  });

  test('Assign to me is off on an item that is the person’s already, and says why under its words', async () => {
    const world = await open();
    await person().click(rowMore(world, 'Tadilat firması seçimi'));
    const assign = await world.view.findByRole('menuitem', { name: 'Assign to me' });
    expect(assign.getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(assign.getAttribute('aria-describedby') ?? '');
    expect(why?.textContent).toBe('Already assigned to you');
    await person().keyboard('{Escape}');
    await person().click(rowMore(world, 'Raf montajı'));
    const free = await world.view.findByRole('menuitem', { name: 'Assign to me' });
    expect(free.getAttribute('aria-disabled')).toBeNull();
    expect(free.getAttribute('aria-describedby')).toBeNull();
    await leave(world);
  });

  test('a guest is offered Open, the copies and Remind me alone', async () => {
    const world = await open({ guest: true });
    await person().click(rowMore(world, 'Raf montajı'));
    expect(await entries(world)).toEqual(['Open', 'Copy', 'Remind me…']);
    await leave(world);
  });

  test('Copy holds the four copies by the words ⌘K lists them by, → opens it and ← closes it back; a phone lists them', async () => {
    const world = await open();
    const copies = ['Copy ID', 'Copy link', 'Copy branch name', 'Copy as Markdown'];
    const wordsOf = (menu: HTMLElement): string[] =>
      [...menu.querySelectorAll('[role^="menuitem"]')].map(spokenWords);
    await person().click(rowMore(world, 'Raf montajı'));
    const menu = await world.view.findByRole('menu');
    const holder = within(menu).getByRole('menuitem', { name: 'Copy' });
    expect(holder.getAttribute('aria-haspopup')).toBe('menu');
    act(() => {
      holder.focus();
    });
    await person().keyboard('{ArrowRight}');
    expect(wordsOf(await world.view.findByRole('menu', { name: 'Copy' }))).toEqual(copies);
    await person().keyboard('{ArrowLeft}');
    await waitFor(() => {
      expect(world.view.getAllByRole('menu')).toHaveLength(1);
    });
    expectFocusOn(holder);
    await leave(world);

    await onPhone(async () => {
      const phone = await open({ path: `?item=${id(6)}` });
      await person().click(within(await panelOf(phone)).getByRole('button', { name: 'More' }));
      const words = await entries(phone);
      expect(copies.filter((copy) => !words.includes(copy))).toEqual([]);
      expect(words).not.toContain('Copy');
      await leave(phone);
    });
  });

  test('in a sorted List Move up and Move down are off, and why is said once under the pair', async () => {
    const world = await open({ path: '?sort=title' });
    await person().click(rowMore(world, 'Raf montajı'));
    const menu = await world.view.findByRole('menu');
    expect(
      within(menu).getAllByText('Sort by Manual order to move up or down', { exact: false }),
    ).toHaveLength(1);
    for (const name of [/^Move up/, /^Move down/])
      expect(within(menu).getByRole('menuitem', { name }).getAttribute('aria-disabled')).toBe(
        'true',
      );
    await leave(world);
  });

  test('a stage is moved and deleted by its lead or an admin alone: a member is not offered either', async () => {
    const world = await open({ role: 'member', path: `?item=${id(2)}` });
    await person().click(within(await panelOf(world)).getByRole('button', { name: 'More' }));
    const offered = await entries(world);
    expect(offered).not.toContain('Delete');
    expect(offered).not.toContain('Move to stage…');
    expect(offered).toContain('Add sub-item');
    await leave(world);
  });

  test('a member is offered Delete on what they made alone, on a row, a card and the panel, as the server allows', async () => {
    const theirs = item(7, { title: 'Başkasının işi', createdBy: IDS.alice });
    const mine = item(8, { title: 'Benim işim', createdBy: IDS.me });
    const items = [...ITEMS, theirs, mine];
    const world = await open({ role: 'member', items });
    await person().click(rowMore(world, 'Başkasının işi'));
    expect(await entries(world)).not.toContain('Delete');
    await person().keyboard('{Escape}');
    await person().click(rowMore(world, 'Benim işim'));
    expect(await entries(world)).toContain('Delete');
    await leave(world);

    const board = await open({ role: 'member', items, path: '?view=board' });
    await person().click(board.view.getByRole('button', { name: /^More for IZM-7/ }));
    expect(await entries(board)).not.toContain('Delete');
    await leave(board);

    const panel = await open({ role: 'member', items, path: `?item=${id(7)}` });
    await person().click(within(await panelOf(panel)).getByRole('button', { name: 'More' }));
    expect(await entries(panel)).not.toContain('Delete');
    await leave(panel);
  });

  test('a done item and one at the third level take no sub-item', async () => {
    const world = await open();
    await person().click(rowMore(world, 'Kira sözleşmesi'));
    expect(await entries(world)).not.toContain('Add sub-item');
    await leave(world);
    const deep = await open({ path: `?item=${id(5)}` });
    await person().click(within(await panelOf(deep)).getByRole('button', { name: 'More' }));
    expect(await entries(deep)).not.toContain('Add sub-item');
    await leave(deep);
  });

  test('Change due date opens the item in the panel with its day picker open on its due date', async () => {
    const world = await open();
    await person().click(rowMore(world, 'Raf montajı'));
    await person().click(await world.view.findByRole('menuitem', { name: /^Change due date/ }));
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    const picker = await world.view.findByRole('dialog', { name: 'Due' });
    const day = picker.querySelector<HTMLElement>('[data-day="2026-11-20"]');
    expect(day?.closest('[role="gridcell"]')?.getAttribute('aria-selected')).toBe('true');
    expectFocusOn(day);
    await leave(world);
  });

  test('Add sub-item opens the item in the panel with its add line open', async () => {
    const world = await open();
    await person().click(rowMore(world, 'Raf montajı'));
    await person().click(await world.view.findByRole('menuitem', { name: 'Add sub-item' }));
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    expect(document.activeElement?.getAttribute('placeholder')).toBe('Title of the sub-item');
    await leave(world);
  });

  test('Move to stage… lists No stage and the stages in the plan’s order; a choice moves it, names the stage and is undone', async () => {
    const world = await open({
      items: [
        ...ITEMS,
        item(7, { typeId: STAGE, title: 'Açılış' }),
        item(8, { typeId: TASK, title: 'Serbest' }),
      ],
    });
    await person().click(rowMore(world, 'Raf montajı'));
    await person().click(await world.view.findByRole('menuitem', { name: 'Move to stage…' }));
    await settle();
    const picker = await world.view.findByRole('listbox', { name: 'Move to stage…' });
    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['No stage', 'Plan', 'Hazırlık', 'Açılış']);
    await person().click(within(picker).getByRole('option', { name: 'Açılış' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(7) } });
    const toast = await world.view.findByText('Moved IZM-6 to Açılış');
    const undo = within(toast.closest('[role="status"], div') ?? document.body).queryByRole(
      'button',
      {
        name: 'Undo',
      },
    );
    await person().click(undo ?? world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(2) } });
    await leave(world);
  });

  test('Undo of a move puts the item back in its place among its siblings, not last (r3 M8)', async () => {
    const world = await open({
      items: [
        ...ITEMS.map((each) =>
          each.id === id(3)
            ? { ...each, rank: 'B' }
            : each.id === id(4)
              ? { ...each, rank: 'D' }
              : each,
        ),
        item(9, { parentId: id(1), depth: 2, rank: 'F', title: 'Üçüncü iş' }),
      ],
    });
    await person().click(rowMore(world, 'Tadilat firması seçimi'));
    await person().click(await world.view.findByRole('menuitem', { name: 'Move to stage…' }));
    await settle();
    const picker = await world.view.findByRole('listbox', { name: 'Move to stage…' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(4), request: { parentId: id(2) } });
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    await settle();
    // Back under Plan, right after Kira sözleşmesi, before Üçüncü iş: where it was.
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(4),
      request: { parentId: id(1), after: id(3) },
    });
    await leave(world);
  });

  test('a card’s Delete deletes it at once', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(world.view.getByRole('button', { name: /^More for IZM-6/ }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.deleted).toEqual([id(6)]);
    await leave(world);
  });

  test('the menu key opens a focused row’s menu, and Shift+F10 a focused card’s: the button is out of the Tab order', async () => {
    const world = await open();
    rowOf(world, 'Kira sözleşmesi').focus();
    await person().keyboard('{ContextMenu}');
    expect(await entries(world)).toContain('Move to stage…');
    await person().keyboard('{Escape}');
    await leave(world);

    const board = await open({ path: '?view=board' });
    const card = board.view.getByRole('listitem', { name: /Kira sözleşmesi/ });
    card.focus();
    await person().keyboard('{Shift>}{F10}{/Shift}');
    expect(await board.view.findByRole('menu', { name: /^More for / })).toBeTruthy();
    await leave(board);
  });
});
