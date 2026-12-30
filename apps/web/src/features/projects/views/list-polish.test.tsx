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
import { ApiError } from '../../../data/errors';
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

/** A create the test answers when it says: `refuse` rejects every one asked so far. */
const heldCreate = (): {
  readonly over: { readonly createWorkItem: () => Promise<never> };
  readonly refuse: (reason: Error) => void;
} => {
  const waiting: ((reason: Error) => void)[] = [];
  return {
    over: {
      createWorkItem: () =>
        new Promise<never>((_, reject: (reason: Error) => void) => {
          waiting.push(reject);
        }),
    },
    refuse: (reason): void => {
      for (const reject of waiting.splice(0)) reject(reason);
    },
  };
};

/** Every add line's text on the page. */
const lineValues = (world: World): string[] =>
  within(world.main())
    .queryAllByPlaceholderText<HTMLInputElement>(PLACEHOLDER)
    .map((field) => field.value);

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
    // Into the line, which opened focused: the limit by a paste, one event, and one character too many by a key.
    await person().paste('x'.repeat(WORK_ITEM_TITLE_MAX));
    await person().keyboard('x');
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

  test('a title on its way is not lost when another add line opens before the server refuses it', async () => {
    const held = heldCreate();
    const world = await open({ over: held.over });
    const field = await openStageLine(world);
    await person().type(field, 'Kayıp başlık A');
    // A row's quick add, pressed while the stage's title is sent by the leave.
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', { name: 'Add sub-item' }),
    );
    await settle();
    held.refuse(new Error('offline'));
    await waitFor(() => {
      expect(lineValues(world)).toContain('Kayıp başlık A');
    });
    await leave(world);
  });

  test('a title on its way is not lost when another stage’s add line opens before the server refuses it', async () => {
    const held = heldCreate();
    const world = await open({ over: held.over });
    const field = await openStageLine(world);
    await person().type(field, 'Kayıp başlık B');
    await person().click(
      within(world.main()).getByRole('button', { name: 'Add item to Hazırlık' }),
    );
    await settle();
    held.refuse(new Error('offline'));
    await waitFor(() => {
      expect(lineValues(world)).toContain('Kayıp başlık B');
    });
    await leave(world);
  });

  test('a refused line the focus has left is no longer a draft: a click on the canvas may close the panel', async () => {
    const held = heldCreate();
    const world = await open({ over: held.over });
    const field = await openStageLine(world);
    await person().type(field, 'Yetim taslak');
    await clickElsewhere(world);
    // On its way, it is still a draft.
    expect(world.main().querySelector('[data-draft-row]')).not.toBeNull();
    held.refuse(new Error('offline'));
    await waitFor(() => {
      expect(lineValues(world)).toContain('Yetim taslak');
      expect(world.main().querySelector('[data-draft-row]') === null).toBe(true);
    });
    // Back in it, it is a draft again.
    await person().click(within(world.main()).getByPlaceholderText(PLACEHOLDER));
    expect(world.main().querySelector('[data-draft-row]')).not.toBeNull();
    await leave(world);
  });

  test('Tab out of an empty line gives the focus to its row, never to the page', async () => {
    const world = await open();
    await openStageLine(world);
    await person().tab();
    await settle();
    expect(addLineOpen(world)).toBe(false);
    // On a row of the List, the one the line was opened from: never the page.
    const focused = document.activeElement;
    expect(focused instanceof HTMLElement && focused.closest('[role="row"]') !== null).toBe(true);
    await leave(world);
  });

  test('a create the server forbids gives the title back to the line', async () => {
    const world = await open({
      over: {
        createWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'Not yours.')),
      },
    });
    const field = await openStageLine(world);
    await person().type(field, 'Yetkisiz iş{Enter}');
    await waitFor(() => {
      expect(lineValues(world)).toContain('Yetkisiz iş');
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

  test('the row open in the panel shows its checkbox too', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    expect(within(rowOf(world, 'Raf montajı')).getByRole('checkbox')).toBeDefined();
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

  test('a guest gets no add line and no quick add', async () => {
    const world = await open({ guest: true });
    expect(within(world.main()).queryByRole('button', { name: /^Add item to/ })).toBeNull();
    expect(
      within(world.main()).queryAllByRole('button', { name: /^Add (sub-item|item beside it)$/ }),
    ).toHaveLength(0);
    // The rows are drawn: the guest sees the work, only not the controls that add to it.
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });

  test('a grouped List has no quick add: there is no place under a row there', async () => {
    const world = await open({ path: '?group=status' });
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    expect(
      within(world.main()).queryAllByRole('button', { name: /^Add (sub-item|item beside it)$/ }),
    ).toHaveLength(0);
    await leave(world);
  });
});
