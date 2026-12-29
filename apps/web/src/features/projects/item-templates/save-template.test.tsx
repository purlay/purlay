/** An item saved as a template from its menu (D-516): for who may, with a name and what is kept, and once however often it is sent. */
import { afterEach, describe, expect, test } from 'bun:test';
import { ITEM_TEMPLATE_TOO_LARGE_MESSAGE } from '@purlay/types';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { itemTemplatesServer, template } from '../testing/item-templates-server';
import {
  ITEMS,
  PROJECT,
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
import { settleHold } from '../testing/settle-hold';

installDom();
tallViewports();
afterEach(async () => {
  await clearToasts();
});

const menuOf = async (world: World, title: string): Promise<HTMLElement> => {
  fireEvent.contextMenu(rowOf(world, title));
  return await world.view.findByRole('menu');
};
const windowOf = async (world: World, title: string): Promise<HTMLElement> => {
  const menu = await menuOf(world, title);
  await person().click(within(menu).getByRole('menuitem', { name: 'Save as a template…' }));
  return await world.view.findByRole('dialog', { name: 'Save as a template' });
};
const nameIn = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Template name' });
const save = async (dialog: HTMLElement): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name: 'Save template' }));
  await settle();
};

describe('Save as a template', () => {
  test('is absent for a member who does not lead the project, and there for its lead', async () => {
    const member = await open({ role: 'member', over: itemTemplatesServer([]).api });
    const menu = await menuOf(member, 'Tadilat firması seçimi');
    expect(within(menu).queryByRole('menuitem', { name: 'Save as a template…' })).toBeNull();
    await leave(member);

    const lead = await open({
      role: 'member',
      project: { ...PROJECT, leadId: IDS.me },
      over: itemTemplatesServer([]).api,
    });
    const theirs = await menuOf(lead, 'Tadilat firması seçimi');
    expect(within(theirs).getByRole('menuitem', { name: 'Save as a template…' })).toBeDefined();
    await leave(lead);
  });

  test('opens on the item’s title, says what is kept of this item, and saves it', async () => {
    const server = itemTemplatesServer([]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    expect(nameIn(dialog).value).toBe('Tadilat firması seçimi');
    expectFocusOn(nameIn(dialog));
    const kept = within(dialog)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent);
    expect(kept).toEqual([
      'Title, type, and status',
      '1 sub-item',
      'Assignee',
      'Dates, as days after the day it is used',
    ]);
    await expectNoAxeViolations(dialog);
    await save(dialog);
    expect(server.saved).toEqual([
      { id: expect.any(String) as string, name: 'Tadilat firması seçimi', fromItemId: id(4) },
    ]);
    expect(world.view.getByText('“Tadilat firması seçimi” is saved as a template')).toBeDefined();
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    // New item has it at once, its list read again.
    const [, more] = within(
      within(world.main()).getByRole('group', { name: 'New item' }),
    ).getAllByRole('button');
    if (more === undefined) throw new Error('no menu of New item');
    await person().click(more);
    const inMenu = await world.view.findByRole('menuitem', { name: 'Tadilat firması seçimi' });
    // Its whole name is had though the menu shows two lines of it.
    expect(inMenu.querySelector('[title="Tadilat firması seçimi"]')).not.toBeNull();
    await leave(world);
  });

  test('a name taken or none is said at the field and nothing is sent', async () => {
    const server = itemTemplatesServer([template(1, 'Sürüm')]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    await person().clear(nameIn(dialog));
    await save(dialog);
    expect(within(dialog).getByText('Give the template a name.')).toBeDefined();
    expect(nameIn(dialog).getAttribute('aria-invalid')).toBe('true');
    expectFocusOn(nameIn(dialog));
    await person().type(nameIn(dialog), 'SÜRÜM');
    expect(within(dialog).getByText(/already has a template with this name/)).toBeDefined();
    await save(dialog);
    expect(server.saved).toHaveLength(0);
    await leave(world);
  });

  test('a name somebody took meanwhile is the server’s to say, and what was typed stays', async () => {
    const server = itemTemplatesServer([], (call) =>
      call === 'createItemTemplate' ? new ApiError(409, 'ITEM_TEMPLATE_NAME_TAKEN', 'no') : null,
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    await save(dialog);
    expect(within(dialog).getByText(/already has a template with this name/)).toBeDefined();
    expect(nameIn(dialog).value).toBe('Tadilat firması seçimi');
    await leave(world);
  });

  test('sent again after a lost answer, it is under the same id', async () => {
    const server = itemTemplatesServer([], (call, times) =>
      call === 'createItemTemplate' && times === 1 ? new TypeError('Failed to fetch') : null,
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    await save(dialog);
    expect(within(dialog).getByText(/^The template wasn’t saved\./)).toBeDefined();
    await save(dialog);
    expect(server.saved).toHaveLength(2);
    expect(server.saved[1]?.id).toBe(server.saved[0]?.id ?? '');
    expect(server.now()).toHaveLength(1);
    await leave(world);
  });

  test('an item with more under it than a template holds is refused before it is sent', async () => {
    const server = itemTemplatesServer([]);
    const world = await open({
      over: server.api,
      items: [
        ...ITEMS,
        ...Array.from({ length: 50 }, (_, at) => item(100 + at, { parentId: id(4), depth: 3 })),
      ],
    });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    expect(within(dialog).getByText(/at most 50 sub-items, and this item has 51/)).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Save template' })).toHaveProperty(
      'disabled',
      true,
    );
    await person().type(nameIn(dialog), '{Enter}');
    await settle();
    expect(server.saved).toHaveLength(0);
    await leave(world);
  });

  test('Escape closes it, and the focus goes back to the item’s row', async () => {
    const world = await open({ over: itemTemplatesServer([]).api });
    const row = rowOf(world, 'Tadilat firması seçimi');
    within(row).getAllByRole('button')[0]?.focus();
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(world.view.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(rowOf(world, 'Tadilat firması seçimi').contains(document.activeElement)).toBe(true);
    });
    await leave(world);
  });
});

describe('A description too long to keep', () => {
  test('is said as that, not under the name', async () => {
    const server = itemTemplatesServer([], (call) =>
      call === 'createItemTemplate'
        ? new ApiError(400, 'VALIDATION_FAILED', 'no', {
            fromItemId: ITEM_TEMPLATE_TOO_LARGE_MESSAGE,
          })
        : null,
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world, 'Tadilat firması seçimi');
    await save(dialog);
    expect(
      within(dialog).getByText(
        'This item’s descriptions are too long to keep together. Shorten one and try again.',
      ),
    ).toBeDefined();
    expect(nameIn(dialog).getAttribute('aria-invalid')).toBeNull();
    expect(nameIn(dialog).getAttribute('aria-describedby')).toBeNull();
    await leave(world);
  });
});
