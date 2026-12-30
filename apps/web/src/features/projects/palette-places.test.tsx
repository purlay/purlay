/**
 * What a project's screen offers the palette (D-420): the List's row, the Board's card and the Timeline's row in focus offer the
 * item's menu, entry for entry; the rows chosen offer what their menu does to them all, headed as the bar says; an item named by
 * its key (`IZM-6`, or `6`) offers Open and its actions; the panel offers its open item; Move to stage… goes on to the stages
 * its picker lists, and a choice moves the item as the picker does. Asked as the palette source asks (`paletteGroups`).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { IDS } from '../../testing/fixtures';
import { person } from '../../testing/user';
import { paletteGroups, publishedNow, type ActionGroup, type PaletteAsk } from './palette-actions';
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
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const ask = (from: Element | null, query = ''): readonly ActionGroup[] =>
  paletteGroups(publishedNow(), { from, query } satisfies PaletteAsk);

const labels = (group: ActionGroup | undefined): string[] =>
  group?.actions.map((action) => action.label) ?? [];

const run = async (group: ActionGroup | undefined, label: string): Promise<void> => {
  const action = group?.actions.find((each) => each.label === label);
  if (action === undefined) throw new Error(`no ${label}`);
  await act(async () => {
    action.run();
    await Promise.resolve();
  });
  await settle();
};

const cardOf = (world: World, title: string): HTMLElement => {
  const found = [...world.main().querySelectorAll<HTMLElement>('[data-board-card]')].find((card) =>
    card.textContent.includes(title),
  );
  if (found === undefined) throw new Error(`no card ${title}`);
  return found;
};

const choose = async (row: HTMLElement): Promise<void> => {
  act(() => {
    row.focus();
  });
  await person().keyboard(' ');
  await settle();
};

/** What ⌘K alone has: the menus leave an item's fields to their own pickers (D-531). */
const FIELDS = ['Status…', 'Priority…', 'Assignee…', 'Labels…', 'Estimate…'];
/** Those of the rows chosen: an estimate is given to one item at a time (D-511). */
const CHOSEN_FIELDS = FIELDS.filter((label) => label !== 'Estimate…');

const SHARED = [
  'Assign to me',
  'Change due date',
  ...FIELDS,
  'Copy ID',
  'Copy link',
  'Copy branch name',
  'Copy as Markdown',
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

describe('the List', () => {
  test('a row in focus offers its menu, entry for entry, under Actions for its key', async () => {
    const world = await open();
    const [group, ...rest] = ask(rowOf(world, 'Raf montajı'));
    expect(rest).toEqual([]);
    expect(group?.heading).toBe('Actions for IZM-6');
    expect(labels(group)).toEqual(['Open', ...SHARED]);
    // An action off for a reason is off here too, with the menu's reason.
    const [mine] = ask(rowOf(world, 'Tadilat firması seçimi'));
    expect(mine?.actions.find((action) => action.id === 'assign-me')?.state).toEqual({
      on: false,
      reason: 'Already assigned to you',
    });
    await leave(world);
  });

  test('its actions do what the menu’s do: Assign to me sends the change, Copy link says it; Move to stage…’s own run waits for its choices', async () => {
    const world = await open();
    const [group] = ask(rowOf(world, 'Raf montajı'));
    await run(group, 'Assign to me');
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { assigneeId: IDS.me },
    });
    await run(group, 'Copy link');
    expect(await world.view.findByText('Link copied')).toBeDefined();
    // In the palette Move to stage… goes on to its choices (`steps`): its own run, the menu's picker, opens nothing.
    await run(group, 'Move to stage…');
    expect(world.updated).toHaveLength(1);
    expect(world.view.queryByRole('listbox', { name: 'Move to stage…' })).toBeNull();
    await leave(world);
  });

  test('nothing in focus and nothing chosen offers nothing; a guest is offered Open, Copy ID, Copy link and Remind me alone', async () => {
    const world = await open();
    expect(ask(null)).toEqual([]);
    expect(ask(document.body)).toEqual([]);
    await leave(world);
    const guest = await open({ guest: true });
    expect(labels(ask(rowOf(guest, 'Raf montajı'))[0])).toEqual([
      'Open',
      'Copy ID',
      'Copy link',
      'Copy branch name',
      'Copy as Markdown',
      'Remind me…',
    ]);
    await leave(guest);
  });

  test('rows chosen are offered as their menu offers them, headed as the bar says; a row outside the choice is offered alone', async () => {
    const world = await open();
    await choose(rowOf(world, 'Raf montajı'));
    // One chosen and nothing in focus: that one.
    expect(ask(null)[0]?.heading).toBe('Actions for IZM-6');
    await choose(rowOf(world, 'Kira sözleşmesi'));
    const [chosen] = ask(rowOf(world, 'Raf montajı'));
    expect(chosen?.heading).toBe('2 selected');
    expect(chosen?.weight).toBe(3);
    expect(labels(chosen)).toEqual([
      'Assign to me',
      ...CHOSEN_FIELDS,
      'Copy IDs',
      'Copy links',
      'Delete',
    ]);
    // Nothing in focus, two chosen: them, less surely than a row in focus.
    expect(ask(null)[0]).toMatchObject({ heading: '2 selected', weight: 2 });
    // A row outside the choice: that row alone, the choice left as it is.
    expect(ask(rowOf(world, 'Tadilat firması seçimi'))[0]?.heading).toBe('Actions for IZM-4');
    await run(chosen, 'Assign to me');
    expect(world.updated.map((each) => each.itemId).sort()).toEqual([id(3), id(6)].sort());
    await run(ask(null)[0], 'Delete');
    await settle();
    expect(world.deleted.toSorted()).toEqual([id(3), id(6)]);
    await leave(world);
  });

  test('an item named by its key, or its number alone, offers Open with its title and its actions; another project’s key, none', async () => {
    const world = await open();
    for (const query of ['IZM-6', 'izm-6', '6', ' 6 ']) {
      const [found] = ask(null, query);
      expect(found).toMatchObject({ found: true, heading: 'Actions for IZM-6' });
      expect(found?.hints).toEqual({ open: 'Raf montajı' });
      expect(labels(found)).toEqual(['Open', ...SHARED]);
    }
    expect(ask(null, 'OFS-6')).toEqual([]);
    expect(ask(null, '99')).toEqual([]);
    expect(ask(null, 'raf')).toEqual([]);
    // A key's number has no leading zero, typed alone or after the key, and only a-z is raised: a dotless ı is no i.
    for (const query of ['06', 'IZM-06', 'ızm-6']) expect(ask(null, query)).toEqual([]);
    // Found and in focus: offered once, as found.
    expect(ask(rowOf(world, 'Raf montajı'), '6')).toHaveLength(1);
    // Found beside another in focus: both, what was found first.
    expect(ask(rowOf(world, 'Tadilat firması seçimi'), '6').map((group) => group.heading)).toEqual([
      'Actions for IZM-6',
      'Actions for IZM-4',
    ]);
    await run(ask(null, '6')[0], 'Open');
    expect(world.here()).toContain(`item=${id(6)}`);
    await leave(world);
  });

  test('Move to stage… goes on to the stages its picker lists, the item’s own checked; a choice moves it as the picker does', async () => {
    const world = await open({
      items: [
        ...ITEMS,
        item(7, { typeId: STAGE, title: 'Açılış' }),
        item(8, { typeId: TASK, title: 'Serbest' }),
      ],
    });
    const [group] = ask(rowOf(world, 'Raf montajı'));
    const step = group?.steps['move-to-place'];
    expect(step?.title).toBe('Move to stage…');
    expect(step?.subject).toBe('IZM-6');
    const choices = step?.items() ?? [];
    expect(choices.map((choice) => choice.label)).toEqual([
      'No stage',
      'Plan',
      'Hazırlık',
      'Açılış',
    ]);
    expect(
      choices.filter((choice) => choice.checked === true).map((choice) => choice.label),
    ).toEqual(['Hazırlık']);
    expect(choices.every((choice) => choice.after === 'return')).toBe(true);
    // Headed by what is moving: the field says the action, the chip the key.
    expect(choices.every((choice) => choice.section?.label === 'Raf montajı')).toBe(true);
    // The stage it is in already changes nothing.
    await act(async () => {
      await choices[2]?.run();
    });
    expect(world.updated).toEqual([]);
    await act(async () => {
      await choices[3]?.run();
    });
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(7) } });
    expect(await world.view.findByText('Moved IZM-6 to Açılış')).toBeDefined();
    // No stage takes it out of every stage; an item at the top already is left where it is.
    const [plain] = ask(rowOf(world, 'Serbest'));
    const out = plain?.steps['move-to-place']?.items()[0];
    expect(out).toMatchObject({ label: 'No stage', checked: true });
    await act(async () => {
      await out?.run();
    });
    expect(world.updated).toHaveLength(1);
    const [moved] = ask(rowOf(world, 'Raf montajı'));
    await act(async () => {
      await moved?.steps['move-to-place']?.items()[0]?.run();
    });
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: null } });
    await leave(world);
  });
});

describe('the Board', () => {
  test('a card in focus offers its menu’s shared entries; the cards chosen, theirs', async () => {
    const world = await open({ path: '?view=board' });
    const [card] = ask(cardOf(world, 'Raf montajı'));
    expect(card?.heading).toBe('Actions for IZM-6');
    expect(labels(card)).toEqual(['Open', ...SHARED]);
    await choose(cardOf(world, 'Raf montajı'));
    await choose(cardOf(world, 'Kira sözleşmesi'));
    expect(ask(null)[0]).toMatchObject({ heading: '2 selected', weight: 2 });
    await run(ask(null)[0], 'Delete');
    await settle();
    expect(world.deleted.toSorted()).toEqual([id(3), id(6)]);
    await leave(world);
  });
});

describe('the Timeline', () => {
  test('a row in focus offers its menu, which has no Delete; nothing is chosen there', async () => {
    const world = await open({ path: '?view=timeline' });
    const row = world.main().querySelector(`[data-item-id="${id(6)}"]`);
    const [group] = ask(row);
    expect(group?.heading).toBe('Actions for IZM-6');
    expect(labels(group)).toEqual(['Open', ...SHARED.slice(0, -1)]);
    expect(ask(null, 'IZM-4')[0]?.heading).toBe('Actions for IZM-4');
    await leave(world);
  });
});

describe('the panel', () => {
  test('offers its open item without Open, surest with the focus in it, and only when nothing surer is otherwise', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    const panel = world.view.container.querySelector('[data-item-panel]');
    const [inPanel] = ask(panel);
    expect(inPanel).toMatchObject({ heading: 'Actions for IZM-6', weight: 3 });
    expect(labels(inPanel)).not.toContain('Open');
    expect(labels(inPanel)).toContain('Copy ID');
    expect(ask(null)[0]).toMatchObject({ heading: 'Actions for IZM-6', weight: 1 });
    // A row of the List in focus is surer than the panel's item.
    expect(ask(rowOf(world, 'Tadilat firması seçimi'))[0]?.heading).toBe('Actions for IZM-4');
    const move = ask(panel)[0]?.steps['move-to-place']?.items() ?? [];
    await act(async () => {
      await move[1]?.run();
    });
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(1) } });
    await run(ask(panel)[0], 'Delete');
    await settle();
    expect(world.deleted).toEqual([id(6)]);
    await leave(world);
  });

  test('an item gone from the project offers nothing', async () => {
    const world = await open({ path: `?item=${id(99)}` });
    expect(ask(null)).toEqual([]);
    await leave(world);
  });
});
