/** New item from a template (D-516): nothing a person sees or writes there is lost, whatever the answer and whichever the project. */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type {
  CreateWorkItemRequest,
  MadeFromItemTemplate,
  UseItemTemplateRequest,
  WorkItem,
} from '@purlay/types';
import type { ItemTemplatesApi } from '../../../data/endpoints/projects-item-templates';
import { personLeft } from '../../../lib/page-person';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { PlainRichSurface } from '../../../testing/plain-rich-surface';
import { person } from '../../../testing/user';
import { itemTemplatesServer, template } from '../testing/item-templates-server';
import {
  chooseTemplate as choose,
  newItemMenu as menuOf,
  newItemMore as moreOf,
  newItemTitle as titleIn,
  newItemWindow as windowOf,
} from '../testing/new-item-window';
import {
  DOING,
  OTHER_PROJECT_ID,
  PROJECT,
  ROW,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  open,
  recordOf,
  settle,
  tallViewports,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';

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
  { title: 'Sürüm çıkar', priority: 'high', statusId: DOING },
  { title: 'Dalı kes' },
]);
const BUG = template(2, 'Hata kaydı', [{ title: 'Hata: ' }]);
const press = async (dialog: HTMLElement, name: string): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
const pick = async (
  world: Awaited<ReturnType<typeof open>>,
  dialog: HTMLElement,
  field: RegExp | string,
  choice: string,
): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name: field }));
  await person().click(await world.view.findByRole('menuitemradio', { name: choice }));
  await settle();
};

/** A server that makes at the first request and answers it as it says: held until it is let go, or lost. */
const answering = (
  api: ItemTemplatesApi,
  first: (made: MadeFromItemTemplate) => Promise<MadeFromItemTemplate>,
): { readonly api: ItemTemplatesApi; readonly asked: UseItemTemplateRequest[] } => {
  const made = new Map<string, MadeFromItemTemplate>();
  const asked: UseItemTemplateRequest[] = [];
  return {
    asked,
    api: {
      ...api,
      makeFromItemTemplate: async (
        workspaceId,
        projectId,
        templateId,
        input,
      ): Promise<MadeFromItemTemplate> => {
        asked.push(input);
        const earlier = made.get(input.id);
        if (earlier !== undefined) return earlier;
        const now = await api.makeFromItemTemplate(workspaceId, projectId, templateId, input);
        made.set(input.id, now);
        return asked.length === 1 ? await first(now) : now;
      },
    },
  };
};
const lost = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch'));

describe('what New item shows is what is made', () => {
  test('in another project too: the type its template names is in the window', async () => {
    const WORK = {
      id: id(910),
      name: 'Work',
      position: 0,
      glyph: 'task',
      contains: false,
    } as const;
    const PAPER = { ...WORK, id: id(911), name: 'Document', position: 1 };
    const beta = { ...PROJECT, id: OTHER_PROJECT_ID, name: 'Beta', types: [WORK, PAPER] };
    const server = itemTemplatesServer([
      template(1, 'Tutanak', [{ title: 'Tutanak', typeId: PAPER.id }]),
    ]);
    const world = await open({
      over: {
        ...server.api,
        project: (_workspace, projectId) =>
          Promise.resolve(projectId === OTHER_PROJECT_ID ? beta : PROJECT),
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...ROW, projectId: OTHER_PROJECT_ID, name: 'Beta' }],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
      },
    });
    const dialog = await windowOf(world);
    await pick(world, dialog, /^Project: /, 'Beta');
    await choose(world, dialog, 'Tutanak');
    expect(within(dialog).getByRole('button', { name: 'Type: Document' })).toBeDefined();
    await pick(world, dialog, 'Type: Document', 'Work');
    await press(dialog, 'Create');
    expect(server.used[0]?.input.typeId).toBe(WORK.id);
    await leave(world);
  });

  test('the first status chosen over the one a template names is sent', async () => {
    const server = itemTemplatesServer([RELEASE]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await pick(world, dialog, 'Status: In progress', 'To do');
    await press(dialog, 'Create');
    expect(server.used[0]?.input.statusId).toBe(TODO);
    await leave(world);
  });

  test('a description kept as plain text stands as it was written', async () => {
    const plain = template(4, 'Düz', [{ title: 'Düz', body: '*yıldız* 1_2', bodyFormat: 'plain' }]);
    const server = itemTemplatesServer([plain]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Düz');
    expect(dialog.textContent).toContain('*yıldız* 1_2');
    const standIn = dialog.querySelector<HTMLElement>('[data-description-stand-in]');
    if (standIn !== null) fireEvent.focus(standIn);
    // Written on formatted, its stars and underscores are still the words they were.
    await waitFor(() => {
      expect(
        dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]')?.value,
      ).toBe('\\*yıldız\\* 1_2');
    });
    await press(dialog, 'Create');
    expect(server.used[0]?.input.body).toBeUndefined();
    await leave(world);
  });
});

describe('a plain description the editor cannot hold, changed (#3028)', () => {
  const words = 'Adımlar:\n    1_kes_2 *değil*\n# kural';
  const PLAIN = template(5, 'Düz', [{ title: 'Düz', body: words, bodyFormat: 'plain' }]);
  const changed = { body: `${words} x`, bodyFormat: 'plain' };

  const changedIn = async (): Promise<{
    server: ReturnType<typeof itemTemplatesServer>;
    world: Awaited<ReturnType<typeof open>>;
    dialog: HTMLElement;
  }> => {
    const server = itemTemplatesServer([PLAIN]);
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Düz');
    const field = (): HTMLTextAreaElement =>
      within(dialog).getByRole<HTMLTextAreaElement>('textbox', { name: 'Description' });
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value: `${words} x` } });
    await settle();
    return { server, world, dialog };
  };

  test('is sent as the plain text it was written as, not as Markdown', async () => {
    const { server, world, dialog } = await changedIn();
    await press(dialog, 'Create');
    expect(server.used[0]?.input).toMatchObject(changed);
    await leave(world);
  });

  test('stays plain for a plain item once the template is taken out', async () => {
    const asked: CreateWorkItemRequest[] = [];
    const server = itemTemplatesServer([PLAIN]);
    const world = await open({
      over: {
        ...server.api,
        createWorkItem: (_workspace, input): Promise<WorkItem> => {
          asked.push(input);
          return Promise.resolve(recordOf(item(61, { title: input.title })));
        },
      },
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Düz');
    fireEvent.focus(within(dialog).getByRole('textbox', { name: 'Description' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), {
      target: { value: `${words} x` },
    });
    await choose(world, dialog, 'No template');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), {
      target: { value: `${words} x y` },
    });
    await person().type(titleIn(dialog), 'Ayrı');
    await press(dialog, 'Create');
    expect(asked[0]).toMatchObject({ body: `${words} x y`, bodyFormat: 'plain' });
    await leave(world);
  });

  test('is still plain once the window is closed and opened again', async () => {
    const { server, world, dialog } = await changedIn();
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'Title' }), { key: 'Escape' });
    await settle();
    await press(await windowOf(world), 'Create');
    expect(server.used[0]?.input).toMatchObject(changed);
    await leave(world);
  });
});

describe('what is written while an answer is on its way', () => {
  test('is the next one’s: Create and add another fills only what stands empty', async () => {
    let answer = (): void => undefined;
    const server = answering(
      itemTemplatesServer([RELEASE]).api,
      (made) =>
        new Promise((resolve) => {
          answer = (): void => {
            resolve(made);
          };
        }),
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await press(dialog, 'Create and add another');
    await person().type(titleIn(dialog), 'Bir sonraki');
    await pick(world, dialog, 'Priority: High', 'Low');
    answer();
    await settle();
    await settleHold();
    expect(titleIn(dialog).value).toBe('Bir sonraki');
    expect(within(dialog).getByRole('button', { name: 'Priority: Low' })).toBeDefined();
    await leave(world);
  });

  test('or after it was lost is not said to be made: the item made is opened, and the words are New item’s draft', async () => {
    const server = answering(itemTemplatesServer([RELEASE]).api, lost);
    const read: string[] = [];
    const world = await open({
      over: {
        ...server.api,
        workItem: (_workspace, itemId) => {
          read.push(itemId);
          return Promise.resolve(recordOf(item(60, { title: 'Sürüm çıkar' })));
        },
      },
    });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await press(dialog, 'Create');
    expect(world.view.getByText(/^The item was not added/)).toBeDefined();
    await person().clear(titleIn(dialog));
    await person().type(titleIn(dialog), 'Sürüm 0.21');
    await press(dialog, 'Create');
    expect(server.asked).toHaveLength(2);
    // Said once the project's items are read again, as whatever New item makes is.
    const said = await world.view.findByText('IZM-60 had been made already');
    expect(world.view.queryByText(/sub-items? added/)).toBeNull();
    // What was said of the press before is no longer so.
    expect(world.view.queryByText(/^The item was not added/)).toBeNull();
    // It is open already.
    const toasts = said.closest<HTMLElement>('[data-work-toasts]');
    if (toasts === null) throw new Error('no toasts');
    expect(within(toasts).queryByRole('button', { name: 'Open' })).toBeNull();
    await waitFor(() => {
      expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    });
    expect(read).toContain(id(60));
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Sürüm 0.21');
    // What it holds now is another item, under an id of its own.
    await press(again, 'Create');
    expect(server.asked[2]?.id).not.toBe(server.asked[0]?.id ?? '');
    await leave(world);
  });

  test('a first press that never arrived makes it with the words of the second', async () => {
    const server = itemTemplatesServer([RELEASE], (call, times) =>
      call === 'makeFromItemTemplate' && times === 1 ? new TypeError('Failed to fetch') : null,
    );
    const world = await open({ over: server.api });
    const dialog = await windowOf(world);
    await choose(world, dialog, 'Sürüm');
    await press(dialog, 'Create');
    await person().type(titleIn(dialog), ' 0.21');
    await press(dialog, 'Create');
    expect(world.view.getByText('IZM-60 and 1 sub-item added')).toBeDefined();
    await leave(world);
  });

  test('closed after a lost answer and opened again, it is still made once, by another template too', async () => {
    const server = itemTemplatesServer([RELEASE, BUG], (call, times) =>
      call === 'makeFromItemTemplate' && times < 3 ? new TypeError('Failed to fetch') : null,
    );
    const world = await open({ over: server.api });
    await choose(world, await windowOf(world), 'Sürüm');
    const dialog = world.view.getByRole('dialog', { name: 'New item' });
    await press(dialog, 'Create');
    await person().keyboard('{Escape}');
    const again = await windowOf(world);
    await press(again, 'Create');
    await choose(world, again, 'Hata kaydı');
    await press(again, 'Create');
    const [first, second, third] = server.used.map(({ input }) => input.id);
    expect(second).toBe(first ?? '');
    expect(third).toBe(first ?? '');
    await leave(world);
  });
});

describe('a template’s item whose answer was lost, asked for in another project', () => {
  for (const [how, elsewhere] of [
    [
      'chosen in the window',
      async (
        world: Awaited<ReturnType<typeof open>>,
        dialog: HTMLElement,
      ): Promise<HTMLElement> => {
        await pick(world, dialog, /^Project: /, 'No project');
        return dialog;
      },
    ],
    [
      'the window opened there',
      async (world: Awaited<ReturnType<typeof open>>): Promise<HTMLElement> => {
        await person().keyboard('{Escape}');
        return await windowOf(world);
      },
    ],
  ] as const)
    test(`${how}, is the same item still`, async () => {
      const server = itemTemplatesServer([RELEASE]);
      const { api, asked } = answering(server.api, lost);
      const plain: CreateWorkItemRequest[] = [];
      const world = await open({
        over: {
          ...api,
          createWorkItem: (_workspace, input): Promise<WorkItem> => {
            plain.push(input);
            return Promise.resolve(recordOf(item(60, { title: input.title })));
          },
        },
      });
      const dialog = await windowOf(world);
      await choose(world, dialog, 'Sürüm');
      await person().type(titleIn(dialog), ' 2');
      await press(dialog, 'Create');
      const again = await elsewhere(world, dialog);
      expect(titleIn(again).value).toBe('Sürüm çıkar 2');
      await press(again, 'Create');
      const ids = [...asked, ...plain].map(({ id: under }) => under);
      expect(ids).toHaveLength(2);
      expect(ids[1]).toBe(ids[0] ?? '');
      await leave(world);
    });
});

test('a template’s item refused while a plain one was written comes back with its template and what it filled', async () => {
  const server = itemTemplatesServer([RELEASE]);
  let isLost = (): void => undefined;
  const { api, asked } = answering(
    server.api,
    () =>
      new Promise((_resolve, reject) => {
        isLost = (): void => {
          reject(new TypeError('Failed to fetch'));
        };
      }),
  );
  const world = await open({
    over: {
      ...api,
      createWorkItem: (_workspace, input): Promise<WorkItem> =>
        Promise.resolve(recordOf(item(60, { title: input.title }))),
    },
  });
  const dialog = await windowOf(world);
  await choose(world, dialog, 'Sürüm');
  await person().type(titleIn(dialog), ' 2');
  await press(dialog, 'Create');
  await choose(world, dialog, 'No template');
  await person().type(titleIn(dialog), 'Fırça');
  isLost();
  await settle();
  await settleHold();
  await person().keyboard('{Control>}{Enter}{/Control}');
  await settle();
  expect(titleIn(dialog).value).toBe('Sürüm çıkar 2');
  expect(within(dialog).getByRole('button', { name: 'Template: Sürüm' })).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Priority: High' })).toBeDefined();
  await press(dialog, 'Create');
  expect(asked).toHaveLength(2);
  expect(asked[1]?.id).toBe(asked[0]?.id ?? '');
  await leave(world);
});

describe('New item closed', () => {
  test('from its menu gives the focus back to the button of the menu, for a kind and for a template', async () => {
    const world = await open({ over: itemTemplatesServer([RELEASE]).api });
    for (const [role, name] of [
      ['menuitemradio', 'Task'],
      ['menuitem', 'Sürüm'],
    ] as const) {
      const menu = await menuOf(world);
      await person().click(within(menu).getByRole(role, { name }));
      const dialog = await world.view.findByRole('dialog', { name: 'New item' });
      await settle();
      await waitFor(() => {
        expect(dialog.contains(document.activeElement)).toBe(true);
      });
      await person().keyboard('{Escape}');
      await waitFor(() => {
        expectFocusOn(moreOf(world));
      });
    }
    await leave(world);
  });

  test('with a template chosen and nothing written keeps no draft; with something written, all of it', async () => {
    const world = await open({ over: itemTemplatesServer([RELEASE]).api });
    await choose(world, await windowOf(world), 'Sürüm');
    await person().keyboard('{Escape}');
    const empty = await windowOf(world);
    expect(titleIn(empty).value).toBe('');
    expect(within(empty).getByRole('button', { name: 'Use a template' })).toBeDefined();
    await choose(world, empty, 'Sürüm');
    await person().type(titleIn(empty), ' 0.21');
    await person().keyboard('{Escape}');
    const kept = await windowOf(world);
    expect(titleIn(kept).value).toBe('Sürüm çıkar 0.21');
    expect(within(kept).getByRole('button', { name: 'Template: Sürüm' })).toBeDefined();
    await leave(world);
  });
});
