/** The project's Templates window (D-516): used by every member, and for who may, ordered, changed, replaced and deleted. */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { ITEM_TEMPLATE_TOO_LARGE_MESSAGE } from '@purlay/types';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { ITEM_TEMPLATES_PER_PROJECT_MAX, type ItemTemplate } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { PlainRichSurface } from '../../../testing/plain-rich-surface';
import { IDS, WHEN } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  itemTemplatesServer,
  template,
  type ItemTemplatesServer,
} from '../testing/item-templates-server';
import {
  ITEMS,
  PROJECT,
  STAGE,
  clearToasts,
  id,
  item,
  leave,
  open,
  settle,
  snapshotChangedUnseen,
  tallViewports,
  type World,
} from '../testing/project-world';
import {
  actOnTemplate as act,
  openedOnTemplates as opened,
  templateNames as names,
} from '../testing/templates-window';

installDom();
tallViewports();

const realEditor = await import('../../content/editing/rich-editor');
await mock.module('../../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../../content/editing/rich-editor', () => realEditor);
});
afterEach(async () => {
  await clearToasts();
  personLeft();
});

const RELEASE = template(1, 'Sürüm', [
  { title: 'Sürüm çıkar', dueOffsetDays: 5, priority: 'high' },
  { title: 'Dalı kes' },
  { title: 'Etiketle', parentKey: 'n2' },
]);
const BUG = template(2, 'Hata kaydı', [{ title: 'Hata: ' }]);
const EPIC = template(3, 'Çeyrek', [{ title: 'Çeyrek', typeId: STAGE }], { contains: true });
const ALL: readonly ItemTemplate[] = [RELEASE, BUG, EPIC];

describe('the Templates window', () => {
  test('a member uses one from it and is offered nothing else; one that makes a stage is not theirs', async () => {
    const { world, dialog } = await opened(itemTemplatesServer(ALL), { role: 'member' });
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    expect(within(dialog).queryByRole('button', { name: /^Actions for/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'New from an item' })).toBeNull();
    expect(within(dialog).getByText('Only the lead or an admin can use this one')).toBeDefined();
    expect(within(dialog).queryByRole('button', { name: 'Use “Çeyrek”' })).toBeNull();
    expect(within(dialog).getByText('The project’s lead and admins change these')).toBeDefined();
    await expectNoAxeViolations(dialog);
    await person().click(within(dialog).getByRole('button', { name: 'Use “Sürüm”' }));
    const made = await world.view.findByRole('dialog', { name: 'New item' });
    await waitFor(() => {
      expect(within(made).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
        'Sürüm çıkar',
      );
    });
    await leave(world);
  });

  test('in an archived project they are read alone, and the archive is the reason said, to its owner too', async () => {
    const archived = { project: { ...PROJECT, archivedAt: WHEN } };
    const { world, dialog } = await opened(itemTemplatesServer(ALL), archived);
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    expect(
      within(dialog).queryByRole('button', { name: /^(?:Actions for|Use|New from)/ }),
    ).toBeNull();
    expect(within(dialog).queryByText(/lead/)).toBeNull();
    expect(
      within(dialog).getByText('This project is archived. Restore it to change it.'),
    ).toBeDefined();
    await leave(world);

    const none = await opened(itemTemplatesServer([]), archived);
    expect(within(none.dialog).queryByText(/lead/)).toBeNull();
    expect(
      within(none.dialog).getByText('This project is archived. Restore it to change it.'),
    ).toBeDefined();
    await leave(none.world);
  });

  test('a guest has no way to it', async () => {
    const world = await open({ guest: true });
    expect(within(world.main()).queryByRole('button', { name: 'Project actions' })).toBeNull();
    await leave(world);
  });

  test('with none it says how one is made; one not read is said, and read again', async () => {
    const none = await opened(itemTemplatesServer([]));
    expect(within(none.dialog).getByText('No templates yet')).toBeDefined();
    expect(within(none.dialog).getByRole('button', { name: 'New from an item' })).toBeDefined();
    await leave(none.world);

    let refusing = true;
    const { world, dialog } = await opened(
      itemTemplatesServer(ALL, () => (refusing ? new ApiError(500, 'INTERNAL', 'no') : null)),
    );
    expect(await within(dialog).findByText('The templates couldn’t be read')).toBeDefined();
    refusing = false;
    await person().click(within(dialog).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    await leave(world);
  });

  test('its menu moves one up and down, off at the ends, and says the new place', async () => {
    const server = itemTemplatesServer(ALL);
    const { world, dialog } = await opened(server);
    await person().click(world.view.getByRole('button', { name: 'Actions for “Sürüm”' }));
    expect(
      (await world.view.findByRole('menuitem', { name: 'Move up' })).getAttribute('aria-disabled'),
    ).toBe('true');
    await person().keyboard('{Escape}');
    await act(world, 'Sürüm', 'Move down');
    expect(names(dialog)).toEqual(['Hata kaydı', 'Sürüm', 'Çeyrek']);
    expect(within(dialog).getByText('“Sürüm” moved to place 2 of 3')).toBeDefined();
    expect(server.orders).toEqual([[BUG.id, RELEASE.id, EPIC.id]]);
    await act(world, 'Sürüm', 'Move down');
    await person().click(world.view.getByRole('button', { name: 'Actions for “Sürüm”' }));
    expect(
      (await world.view.findByRole('menuitem', { name: 'Move down' })).getAttribute(
        'aria-disabled',
      ),
    ).toBe('true');
    await person().click(await world.view.findByRole('menuitem', { name: 'Move up' }));
    await settle();
    expect(names(dialog)).toEqual(['Hata kaydı', 'Sürüm', 'Çeyrek']);
    await leave(world);
  });

  test('Alt and an arrow move the one the focus is in, which keeps the focus; orders are sent one after the other', async () => {
    const server = itemTemplatesServer(ALL);
    const waiting: (() => void)[] = [];
    const { world, dialog } = await opened(server, {
      over: {
        ...server.api,
        reorderItemTemplates: async (...input) => {
          const answer = await server.api.reorderItemTemplates(...input);
          await new Promise<void>((resolve) => {
            waiting.push(resolve);
          });
          return answer;
        },
      },
    });
    const use = within(dialog).getByRole('button', { name: 'Use “Çeyrek”' });
    use.focus();
    fireEvent.keyDown(use, { key: 'ArrowUp', altKey: true });
    await settle();
    fireEvent.keyDown(use, { key: 'ArrowUp', altKey: true });
    await settle();
    expect(names(dialog)).toEqual(['Çeyrek', 'Sürüm', 'Hata kaydı']);
    expectFocusOn(within(dialog).getByRole('button', { name: 'Use “Çeyrek”' }));
    expect(server.orders).toHaveLength(1);
    waiting.shift()?.();
    await settle();
    expect(server.orders.at(-1)).toEqual([EPIC.id, RELEASE.id, BUG.id]);
    waiting.shift()?.();
    // At the end already: nothing is sent.
    fireEvent.keyDown(use, { key: 'ArrowUp', altKey: true });
    await settle();
    expect(server.orders).toHaveLength(2);
    await leave(world);
  });

  test('an order the server refuses, as somebody added one, is said and the server’s own is shown', async () => {
    const server = itemTemplatesServer(ALL, (call) =>
      call === 'reorderItemTemplates' ? new ApiError(400, 'VALIDATION_FAILED', 'no') : null,
    );
    const { world, dialog } = await opened(server);
    server.elsewhere((templates) => [...templates, template(4, 'Yeni gelen')]);
    await act(world, 'Sürüm', 'Move down');
    await settle();
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek', 'Yeni gelen']);
    expect(world.view.getByText(/^The order wasn’t changed\./)).toBeDefined();
    await leave(world);
  });

  test('a move made with no connection is taken back to the order the server has', async () => {
    const server = itemTemplatesServer(ALL, (call, times) =>
      call === 'reorderItemTemplates' || times > 1 ? new TypeError('Failed to fetch') : null,
    );
    const { world, dialog } = await opened(server);
    await act(world, 'Sürüm', 'Move down');
    await settle();
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    expect(world.view.getByText(/^The order wasn’t changed\./)).toBeDefined();
    await leave(world);
  });

  test('the way back from one goes to its row, and the picker’s keys do not move the row under it', async () => {
    const server = itemTemplatesServer(ALL);
    const { world, dialog } = await opened(server);
    await act(world, 'Hata kaydı', 'Edit');
    await person().click(world.view.getByRole('button', { name: 'All templates' }));
    expectFocusOn(world.view.getByRole('button', { name: 'Actions for “Hata kaydı”' }));

    await act(world, 'Hata kaydı', 'Replace with an item…');
    const picker = await world.view.findByRole('listbox', {
      name: 'Item to replace “Hata kaydı” with',
    });
    fireEvent.keyDown(picker, { key: 'ArrowDown', altKey: true });
    await settle();
    expect(server.orders).toHaveLength(0);
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('with fifty no more are made, and it says why', async () => {
    const fifty = Array.from({ length: ITEM_TEMPLATES_PER_PROJECT_MAX }, (_, n) =>
      template(n + 1, `Şablon ${String(n + 1)}`),
    );
    const { world, dialog } = await opened(itemTemplatesServer(fifty));
    expect(within(dialog).getByRole('button', { name: 'New from an item' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(dialog).getByText(/^A project keeps 50 templates\./)).toBeDefined();
    await leave(world);
  });

  test('deleting asks first; one somebody deleted already is gone as asked', async () => {
    const server = itemTemplatesServer(ALL);
    const { world, dialog } = await opened(server);
    await act(world, 'Hata kaydı', 'Delete');
    const question = await world.view.findByRole('dialog', { name: 'Delete this template?' });
    expect(server.now()).toHaveLength(3);
    server.elsewhere((templates) => templates.filter((each) => each.id !== BUG.id));
    await person().click(within(question).getByRole('button', { name: 'Delete template' }));
    await settle();
    expect(names(dialog)).toEqual(['Sürüm', 'Çeyrek']);
    expect(world.view.getByText('“Hata kaydı” deleted')).toBeDefined();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await act(world, 'Çeyrek', 'Delete');
    const next = await world.view.findByRole('dialog', { name: 'Delete this template?' });
    await person().click(within(next).getByRole('button', { name: 'Delete template' }));
    await settle();
    expect(names(dialog)).toEqual(['Sürüm']);
    expect(server.now()).toEqual([RELEASE]);
    await leave(world);
  });

  test('a delete that fails is said, and the template stays', async () => {
    const server = itemTemplatesServer(ALL, (call) =>
      call === 'deleteItemTemplate' ? new ApiError(500, 'INTERNAL', 'no') : null,
    );
    const { world, dialog } = await opened(server);
    await act(world, 'Hata kaydı', 'Delete');
    const question = await world.view.findByRole('dialog', { name: 'Delete this template?' });
    await person().click(within(question).getByRole('button', { name: 'Delete template' }));
    await settle();
    expect(names(dialog)).toEqual(['Sürüm', 'Hata kaydı', 'Çeyrek']);
    expect(world.view.getByText(/^The template wasn’t deleted\./)).toBeDefined();
    await leave(world);
  });

  test('New from an item opens the save window for the one picked', async () => {
    const { world, dialog } = await opened(itemTemplatesServer(ALL));
    await person().click(within(dialog).getByRole('button', { name: 'New from an item' }));
    await person().click(await world.view.findByRole('option', { name: /Raf montajı/ }));
    const saving = await world.view.findByRole('dialog', { name: 'Save as a template' });
    expect(
      within(saving).getByRole<HTMLInputElement>('textbox', { name: 'Template name' }).value,
    ).toBe('Raf montajı');
    await leave(world);
  });
});

describe('a template replaced with an item', () => {
  const picked = async (world: World, name: RegExp): Promise<HTMLElement> => {
    await act(world, 'Sürüm', 'Replace with an item…');
    await person().click(await world.view.findByRole('option', { name }));
    return await world.view.findByRole('dialog', { name: 'Replace “Sürüm”?' });
  };

  test('says what goes and what comes before anything is sent', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await picked(world, /Tadilat firması/);
    const [goes, comes] = within(dialog).getAllByRole('list');
    expect(goes?.textContent).toContain('2 sub-items');
    // Each side names what it has: neither has a description, and the item no priority.
    expect(goes?.textContent).toStartWith('Title, type, and priority');
    expect(comes?.textContent).toStartWith('Title, type, and status');
    expect(comes?.textContent).toContain('1 sub-item');
    expect(comes?.textContent).toContain('Assignee');
    expect(within(dialog).getByText('Sürüm çıkar')).toBeDefined();
    expect(within(dialog).getByText('IZM-4 Tadilat firması seçimi')).toBeDefined();
    await expectNoAxeViolations(dialog);
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(server.changed).toHaveLength(0);

    const again = await picked(world, /Tadilat firması/);
    await person().click(within(again).getByRole('button', { name: 'Replace template' }));
    await settle();
    expect(server.changed).toEqual([{ fromItemId: id(4), expectedUpdatedAt: RELEASE.updatedAt }]);
    expect(world.view.getByText('“Sürüm” now starts from IZM-4')).toBeDefined();
    await leave(world);
  });

  test('what comes is the item as it is now, whatever the page still shows of it', async () => {
    const server = itemTemplatesServer(ALL);
    const seen = snapshotChangedUnseen();
    const { world } = await opened(server, {
      over: { ...server.api, projectSnapshot: seen.projectSnapshot },
    });
    seen.change([
      ...ITEMS.map((each) =>
        each.id === id(4) ? { ...each, title: 'Yeni ad', assigneeId: IDS.alice } : each,
      ),
      item(90, { parentId: id(4), depth: 3 }),
    ]);
    const dialog = await picked(world, /Tadilat firması/);
    expect(within(dialog).getByText('IZM-4 Yeni ad')).toBeDefined();
    const [, comes] = within(dialog).getAllByRole('list');
    expect(comes?.textContent).toContain('2 sub-items');
    expect(comes?.textContent).toContain('Ayşe Yılmaz');
    await leave(world);
  });

  test('moved out of the project meanwhile, it is said and nothing is asked', async () => {
    const server = itemTemplatesServer(ALL);
    const seen = snapshotChangedUnseen();
    const { world } = await opened(server, {
      over: { ...server.api, projectSnapshot: seen.projectSnapshot },
    });
    seen.change(ITEMS.filter((each) => each.id !== id(4)));
    await act(world, 'Sürüm', 'Replace with an item…');
    await person().click(await world.view.findByRole('option', { name: /Tadilat firması/ }));
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Replace “Sürüm”?' })).toBeNull();
    expect(world.view.getByText(/^The template couldn’t be opened\./)).toBeDefined();
    await leave(world);
  });

  test('changed by somebody meanwhile, nothing is replaced and what goes is shown as it is now', async () => {
    const server = itemTemplatesServer(ALL);
    const { world } = await opened(server);
    const dialog = await picked(world, /Tadilat firması/);
    server.elsewhere((templates) =>
      templates.map((each) =>
        each.id === RELEASE.id
          ? {
              ...template(1, 'Sürüm', [{ title: 'Yeni hali' }]),
              updatedAt: '2026-12-01T10:00:00.000Z',
            }
          : each,
      ),
    );
    await person().click(within(dialog).getByRole('button', { name: 'Replace template' }));
    await settle();
    expect(within(dialog).getByText('Yeni hali')).toBeDefined();
    expect(within(dialog).getByText(/What goes is shown above as it is now/)).toBeDefined();
    await leave(world);
  });

  test('by an item with more under it than a template holds, is refused before it is sent', async () => {
    const { world } = await opened(itemTemplatesServer(ALL), {
      items: [
        ...ITEMS,
        ...Array.from({ length: 50 }, (_, at) => item(100 + at, { parentId: id(4), depth: 3 })),
      ],
    });
    const dialog = await picked(world, /Tadilat firması/);
    expect(within(dialog).getByText(/at most 50 sub-items/)).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Replace template' })).toHaveProperty(
      'disabled',
      true,
    );
    await leave(world);
  });
});

/** A server whose first read of a template is answered when the test says, and the rest at once. */
const firstReadHeld = (
  failure: Error | null = null,
): {
  readonly server: ItemTemplatesServer;
  readonly over: ItemTemplatesServer['api'];
  readonly answerFirst: () => Promise<void>;
} => {
  const server = itemTemplatesServer(ALL);
  let answer: () => void = () => undefined;
  let reads = 0;
  const over: ItemTemplatesServer['api'] = {
    ...server.api,
    itemTemplate: async (...input) => {
      reads += 1;
      if (reads === 1) {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        if (failure !== null) throw failure;
      }
      return await server.api.itemTemplate(...input);
    },
  };
  const answerFirst = async (): Promise<void> => {
    answer();
    await settle();
  };
  return { server, over, answerFirst };
};

describe('one asked for after another', () => {
  test('to be changed: an earlier answer that comes late does not take the window', async () => {
    const { server, over, answerFirst } = firstReadHeld();
    const { world, dialog } = await opened(server, { over });
    await act(world, 'Sürüm', 'Edit');
    await act(world, 'Hata kaydı', 'Edit');
    const name = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Template name' });
    name.focus();
    await answerFirst();
    expect(name.value).toBe('Hata kaydı');
    expectFocusOn(name);
    await leave(world);
  });

  test('to be replaced: an earlier answer that comes late asks nothing', async () => {
    const { server, over, answerFirst } = firstReadHeld();
    const { world } = await opened(server, { over });
    for (const [name, by] of [
      ['Sürüm', /Tadilat firması/],
      ['Hata kaydı', /Raf montajı/],
    ] as const) {
      await act(world, name, 'Replace with an item…');
      await person().click(await world.view.findByRole('option', { name: by }));
      await settle();
    }
    const dialog = world.view.getByRole('dialog', { name: 'Replace “Hata kaydı”?' });
    await answerFirst();
    expect(within(dialog).getByText(/Raf montajı/)).toBeDefined();
    expect(within(dialog).queryByText(/Tadilat firması/) === null).toBe(true);
    await leave(world);
  });

  test('the window left for another view, its answer says nothing there', async () => {
    const { server, over, answerFirst } = firstReadHeld(new ApiError(500, 'INTERNAL', 'no'));
    const { world, dialog } = await opened(server, { over });
    await act(world, 'Sürüm', 'Edit');
    await person().click(within(dialog).getByRole('button', { name: 'Use “Hata kaydı”' }));
    await world.view.findByRole('dialog', { name: 'New item' });
    await answerFirst();
    expect(world.view.queryByText(/couldn’t be opened/)).toBeNull();
    expect(world.view.queryByText(/couldn’t be read/)).toBeNull();
    await leave(world);
  });
});

describe('what is said of it', () => {
  test('one that cannot be read is said of itself, not of them all', async () => {
    const { world } = await opened(
      itemTemplatesServer(ALL, (call) =>
        call === 'itemTemplate' ? new ApiError(500, 'INTERNAL', 'no') : null,
      ),
    );
    await act(world, 'Sürüm', 'Edit');
    expect(world.view.getByText(/^The template couldn’t be opened\./)).toBeDefined();
    await leave(world);
  });

  test('the sentence about what items start from stands only over a list of them', async () => {
    const none = await opened(itemTemplatesServer([]));
    expect(within(none.dialog).queryByText(/^New items start from these/)).toBeNull();
    await leave(none.world);
    const some = await opened(itemTemplatesServer(ALL));
    expect(within(some.dialog).getByText(/^New items start from these/)).toBeDefined();
    await leave(some.world);
  });

  test('while they are read, the place is held in the shape of the list', async () => {
    const server = itemTemplatesServer(ALL);
    const { world, dialog } = await opened(server, {
      over: { ...server.api, itemTemplates: () => new Promise<never>(() => undefined) },
    });
    const rows = dialog.querySelectorAll('[data-skeleton-row]');
    expect(rows).toHaveLength(4);
    // An icon, two lines and a button, as a template's row has.
    expect(rows[0]?.querySelectorAll('.skeleton-shimmer')).toHaveLength(4);
    await leave(world);
  });

  test('to be replaced, who is assigned and the days are named on both sides', async () => {
    const dated = template(1, 'Sürüm', [
      { title: 'Sürüm çıkar', assigneeId: IDS.alice, startOffsetDays: 1, dueOffsetDays: 5 },
    ]);
    const { world } = await opened(itemTemplatesServer([dated]), {
      items: ITEMS.map((each) =>
        each.id === id(4) ? { ...each, startsOn: '2026-11-22', dueOn: '2026-11-25' } : each,
      ),
    });
    await act(world, 'Sürüm', 'Replace with an item…');
    await person().click(await world.view.findByRole('option', { name: /Tadilat firması/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Replace “Sürüm”?' });
    const [goes, comes] = within(dialog).getAllByRole('list');
    expect(goes?.textContent).toContain('Assignee: Ayşe Yılmaz');
    expect(goes?.textContent).toContain('Dates: 1 to 5 days after the day it is used');
    expect(comes?.textContent).toContain('Assignee: Dogancan');
    expect(comes?.textContent).toContain('Dates: 0 to 3 days after the day it is used');
    await leave(world);
  });
});

describe('a replacement too long to keep', () => {
  test('is said as that', async () => {
    const server = itemTemplatesServer(ALL, (call) =>
      call === 'updateItemTemplate'
        ? new ApiError(400, 'VALIDATION_FAILED', 'no', {
            fromItemId: ITEM_TEMPLATE_TOO_LARGE_MESSAGE,
          })
        : null,
    );
    const { world } = await opened(server);
    await act(world, 'Sürüm', 'Replace with an item…');
    await person().click(await world.view.findByRole('option', { name: /Tadilat firması/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Replace “Sürüm”?' });
    await person().click(within(dialog).getByRole('button', { name: 'Replace template' }));
    await settle();
    expect(
      within(dialog).getByText(
        'This item’s descriptions are too long to keep together. Shorten one and try again.',
      ),
    ).toBeDefined();
    await leave(world);
  });
});
