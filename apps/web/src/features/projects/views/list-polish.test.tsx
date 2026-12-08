/**
 * The List's add rows and row controls as the owner asked after v0.10.0 (UI-A):
 *
 * - an add row is committed by leaving it: a title typed and a click elsewhere makes the item, an empty or blank one just
 *   closes, Escape never makes anything, and Enter followed by leaving makes one item, not two;
 * - while an add row is open it is marked as a draft (`data-draft-row`), so a click on empty canvas settles the draft and does
 *   not also close the item panel;
 * - every row's checkbox is drawn at rest, not only under the pointer;
 * - every row has a quick add: a row that can hold items adds under itself, one at the deepest level adds beside itself.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { WORK_ITEM_TITLE_MAX } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DONE,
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
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const PLAN = id(1);
const TADILAT = id(4);
const PLACEHOLDER = 'Item title, then Enter';

const openStageLine = async (world: World): Promise<HTMLInputElement> => {
  await person().click(within(world.main()).getByRole('button', { name: 'Add item to Plan' }));
  await settle();
  const field = within(world.main()).getByPlaceholderText(PLACEHOLDER);
  if (!(field instanceof HTMLInputElement)) throw new Error('the add line is not an input');
  return field;
};

/** A click on the page's heading: somewhere else, that takes no focus. */
const clickElsewhere = async (world: World): Promise<void> => {
  await person().click(within(world.main()).getByRole('heading', { level: 1 }));
  await settle();
};

/** What was asked to be made: each title and where it goes. */
const asked = (world: World): { readonly title: string; readonly parentId: string | undefined }[] =>
  world.created.map(({ title, parentId }) => ({ title, parentId }));

/** Opens what is under Tadilat firması seçimi, where Açılış daveti sits at the deepest level. */
const openTadilat = async (world: World): Promise<void> => {
  const under = rowOf(world, 'Tadilat firması seçimi');
  const show = within(under).queryByRole('button', { name: /^Show what is under/ });
  if (show === null) return;
  await person().click(show);
  await settle();
};

const addLineOpen = (world: World): boolean =>
  within(world.main()).queryByPlaceholderText(PLACEHOLDER) !== null;

describe('an add row is committed by leaving it', () => {
  test('a title typed and a click elsewhere makes the item and closes the row', async () => {
    const world = await open();
    const field = await openStageLine(world);
    await person().type(field, 'Boya siparişi');
    await clickElsewhere(world);
    await waitFor(() => {
      expect(asked(world)).toEqual([{ title: 'Boya siparişi', parentId: PLAN }]);
    });
    await waitFor(() => {
      expect(addLineOpen(world)).toBe(false);
    });
    await leave(world);
  });

  test('an empty or blank row just closes when left, and makes nothing', async () => {
    const world = await open();
    await openStageLine(world);
    await clickElsewhere(world);
    expect(addLineOpen(world)).toBe(false);
    const field = await openStageLine(world);
    await person().type(field, '    ');
    await clickElsewhere(world);
    expect(addLineOpen(world)).toBe(false);
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('Escape closes the row and makes nothing, though a title was typed', async () => {
    const world = await open();
    const field = await openStageLine(world);
    await person().type(field, 'Vazgeçilen iş{Escape}');
    await settle();
    expect(addLineOpen(world)).toBe(false);
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('Enter then a click elsewhere makes one item, not two', async () => {
    const world = await open();
    const field = await openStageLine(world);
    await person().type(field, 'Tek iş{Enter}');
    await clickElsewhere(world);
    await waitFor(() => {
      expect(world.created).toHaveLength(1);
    });
    await settle();
    expect(world.created).toHaveLength(1);
    await leave(world);
  });

  test('a title that cannot be sent stays open with its reason when left', async () => {
    const world = await open();
    const field = await openStageLine(world);
    // Typed into the line, which opened focused: one character too many.
    await person().type(field, 'x'.repeat(WORK_ITEM_TITLE_MAX + 1), { skipClick: true });
    expect(field.value).toHaveLength(WORK_ITEM_TITLE_MAX + 1);
    await clickElsewhere(world);
    expect(addLineOpen(world)).toBe(true);
    expect(within(world.main()).getByRole('alert').textContent).toContain(
      String(WORK_ITEM_TITLE_MAX),
    );
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('a title the server refuses after the row was left comes back to the row, which stays open', async () => {
    const world = await open({
      over: {
        createWorkItem: () => Promise.reject(new Error('offline')),
      },
    });
    const field = await openStageLine(world);
    await person().type(field, 'Kaybolmayan iş');
    await clickElsewhere(world);
    await waitFor(() => {
      expect(
        within(world.main()).queryByPlaceholderText<HTMLInputElement>(PLACEHOLDER)?.value,
      ).toBe('Kaybolmayan iş');
    });
    await settle();
    expect(addLineOpen(world)).toBe(true);
    await leave(world);
  });

  test('a title refused after Enter, the row left while it was on its way, comes back to the row', async () => {
    // The refusal arrives after the click elsewhere: the row is left while the title is still on its way.
    let refuse: (reason: Error) => void = () => undefined;
    const world = await open({
      over: {
        createWorkItem: () =>
          new Promise((_, reject: (reason: Error) => void) => {
            refuse = reject;
          }),
      },
    });
    const field = await openStageLine(world);
    await person().type(field, 'Geri gelen iş{Enter}');
    await clickElsewhere(world);
    refuse(new Error('offline'));
    await waitFor(() => {
      expect(
        within(world.main()).queryByPlaceholderText<HTMLInputElement>(PLACEHOLDER)?.value,
      ).toBe('Geri gelen iş');
    });
    await leave(world);
  });

  test('an open add row is marked as a draft, and the mark goes with it', async () => {
    const world = await open();
    expect(world.main().querySelector('[data-draft-row]')).toBeNull();
    await openStageLine(world);
    expect(world.main().querySelector('[data-draft-row]')).not.toBeNull();
    await clickElsewhere(world);
    expect(world.main().querySelector('[data-draft-row]')).toBeNull();
    await leave(world);
  });
});

describe('the row controls', () => {
  test('every row’s checkbox is drawn at rest, not only under the pointer', async () => {
    const world = await open();
    const box = within(rowOf(world, 'Raf montajı')).getByRole('checkbox');
    expect(box.className.split(/\s+/)).not.toContain('opacity-0');
    await leave(world);
  });

  test('a row that can hold items adds under itself from its quick add', async () => {
    const world = await open();
    const row = rowOf(world, 'Tadilat firması seçimi');
    await person().click(within(row).getByRole('button', { name: 'Add sub-item' }));
    await settle();
    const field = must(within(world.main()).queryByPlaceholderText(PLACEHOLDER));
    await person().type(field, 'Kapı ölçüsü{Enter}');
    await waitFor(() => {
      expect(asked(world)).toEqual([{ title: 'Kapı ölçüsü', parentId: TADILAT }]);
    });
    await leave(world);
  });

  test('a row at the deepest level adds beside itself, under the same parent', async () => {
    const world = await open();
    await openTadilat(world);
    const row = rowOf(world, 'Açılış daveti');
    expect(within(row).queryByRole('button', { name: 'Add sub-item' })).toBeNull();
    await person().click(within(row).getByRole('button', { name: 'Add item beside it' }));
    await settle();
    const field = must(within(world.main()).queryByPlaceholderText(PLACEHOLDER));
    await person().type(field, 'Davetli listesi');
    await clickElsewhere(world);
    await waitFor(() => {
      expect(asked(world)).toEqual([{ title: 'Davetli listesi', parentId: TADILAT }]);
    });
    await leave(world);
  });

  test('Escape on a line opened beside a row gives the focus back to that row', async () => {
    const world = await open();
    await openTadilat(world);
    const row = rowOf(world, 'Açılış daveti');
    await person().click(within(row).getByRole('button', { name: 'Add item beside it' }));
    await settle();
    await person().keyboard('{Escape}');
    await settle();
    expect(addLineOpen(world)).toBe(false);
    expectFocusOn(rowOf(world, 'Açılış daveti').closest('[role="row"]'));
    await leave(world);
  });

  test('no quick add under a closed stage, which takes nothing new', async () => {
    const closed = ITEMS.map((each) =>
      each.id === id(1) ? { ...each, state: 'done' as const, statusId: DONE } : each,
    );
    const world = await open({ items: closed });
    const row = rowOf(world, 'Kira sözleşmesi');
    expect(within(row).queryByRole('button', { name: 'Add sub-item' })).toBeNull();
    // A stage still open keeps it.
    expect(
      within(rowOf(world, 'Raf montajı')).queryByRole('button', { name: 'Add sub-item' }),
    ).not.toBeNull();
    await leave(world);
  });
});
