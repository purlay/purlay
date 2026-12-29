/**
 * The items with no project (D-364; the Issues screen of D-254, which projects absorbed) as a person meets them, drawn as a
 * project is (G0 M7): the same List and Board, panel, toolbar and add row, over the items' own facts. A row shows the status
 * its state stands for (To do, Done) and no key; a status change is sent as the state; a new item is made in no project;
 * nothing is offered under another item, as the server holds. Its old addresses still land here, and an item a link names
 * opens in its own project when it is in one. The module's absence asks and draws nothing.
 */
import { itemHref } from '../../router/project-addresses';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  ChangeWorkItemsRequest,
  ChangedWorkItem,
  CreateWorkItemRequest,
  MeResponse,
  ModuleId,
  UpdateWorkItemRequest,
  WorkItem,
  WorkItemPage,
} from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { expectFocusOn } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { IDS, WHEN, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import { inTrash, OTHER_PROJECT_ID, PROJECT, ROW, TASK, TODO } from './testing/project-world';

installDom();

// The List and the Board draw their rows in windows: jsdom lays nothing out, so every viewport is given a tall height here.
// The prototype is held, not looked up again at the end: the DOM's globals may be gone by then.
let height: PropertyDescriptor | undefined;
let element: object | undefined;
beforeAll(() => {
  element = Element.prototype;
  height = Object.getOwnPropertyDescriptor(element, 'clientHeight');
  Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => 2000 });
});
afterAll(() => {
  if (element !== undefined && height !== undefined)
    Object.defineProperty(element, 'clientHeight', height);
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** The Projects toasts live in one store for the whole run: each said here is taken away, so the next test starts with none. */
const clearToasts = async (): Promise<void> => {
  for (const toast of document.querySelectorAll('[aria-live="polite"] > div'))
    fireEvent.keyDown(toast, { key: 'Escape' });
  await settle();
};

afterEach(async () => {
  await clearToasts();
});

const anItem = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  id: `0199155c-${(0x7000 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`,
  rank: null,
  title: `Item ${String(n)}`,
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  assigneeId: null,
  createdBy: IDS.alice,
  createdAt: '2026-09-09T11:00:00.000Z',
  updatedAt: '2026-09-09T11:00:00.000Z',
  updatedBy: IDS.alice,
  projectId: null,
  typeId: null,
  statusId: null,
  parentId: null,
  number: null,
  priority: 'none',
  commentCount: 0,
  depth: 1,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  ...over,
});

const page = (data: readonly WorkItem[], nextCursor: string | null = null): WorkItemPage => ({
  data: [...data],
  nextCursor,
});

/** A session on a server that runs these modules, in this role, or as a guest let into projects. */
const session = (
  modules: readonly ModuleId[],
  role: 'owner' | 'member' | 'guest' = 'owner',
): MeResponse => {
  const base = aSession();
  return {
    ...base,
    modules: [...modules],
    memberships: base.memberships.map((membership) => ({
      ...membership,
      role: role === 'guest' ? 'member' : role,
      ...(role === 'guest'
        ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } }
        : {}),
    })),
  };
};

const visit = async (
  api: Partial<Api>,
  options: {
    path?: string;
    modules?: readonly ModuleId[];
    role?: 'owner' | 'member' | 'guest';
    locale?: 'tr';
  } = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const modules = options.modules ?? ['chat', 'projects'];
  // The screens these addresses draw and what they open are chunks of their own: read before the render, so a cold run (CI's,
  // every file a fresh transpile) does not find a dialog or the opened item still loading when the test looks (#1810, #1707).
  await Promise.all([
    import('./no-project-screen'),
    import('./new-project-dialog'),
    import('./overview-screen'),
    import('./opened-item'),
    import('./item-route'),
  ]);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: options.path ?? '/w/acme/projects/none',
      api: aSignedInApi({
        me: () => Promise.resolve(session(modules, options.role ?? 'owner')),
        // The sidebar's overview: no project in use.
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
        itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        itemFollow: () => Promise.resolve({ following: false }),
        ...api,
      }),
      ...(options.locale === undefined ? {} : { locale: options.locale }),
    },
  );
  await settle();
  return view;
};

/** A world of items in no project that answers its changes as the server does: a state for a status, never a type. */
const world = (
  start: readonly WorkItem[],
): {
  readonly api: Partial<Api>;
  readonly created: CreateWorkItemRequest[];
  readonly updated: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
} => {
  let items = [...start];
  const created: CreateWorkItemRequest[] = [];
  const updated: { itemId: string; request: UpdateWorkItemRequest }[] = [];
  return {
    created,
    updated,
    api: {
      workItems: () => Promise.resolve(page(items)),
      workItem: (_workspace, itemId) =>
        Promise.resolve(items.find((each) => each.id === itemId) ?? anItem(99)),
      createWorkItem: (_workspace, input): Promise<WorkItem> => {
        created.push(input);
        const made = anItem(50 + created.length, { title: input.title });
        items = [made, ...items];
        return Promise.resolve(made);
      },
      updateWorkItem: (_workspace, itemId, request): Promise<ChangedWorkItem> => {
        updated.push({ itemId, request });
        if (request.status !== undefined)
          return Promise.reject(new ApiError(400, 'VALIDATION_FAILED', 'no status here'));
        const was = items.find((each) => each.id === itemId) ?? anItem(99);
        const now: WorkItem = {
          ...was,
          ...(request.state === undefined ? {} : { state: request.state }),
          ...(request.title === undefined ? {} : { title: request.title }),
          ...(request.assigneeId === undefined ? {} : { assigneeId: request.assigneeId }),
          updatedAt: '2026-12-01T09:00:00.000Z',
        };
        items = items.map((each) => (each.id === itemId ? now : each));
        return Promise.resolve({ ...now, previousUpdatedBy: null } satisfies ChangedWorkItem);
      },
    },
  };
};

const rows = (view: Awaited<ReturnType<typeof visit>>): HTMLElement[] => [
  ...view.getByRole('main').querySelectorAll<HTMLElement>('[data-item-row]'),
];
const rowOf = (view: Awaited<ReturnType<typeof visit>>, title: string): HTMLElement => {
  const found = rows(view).find((row) => row.textContent.includes(title));
  if (found === undefined) throw new Error(`no row ${title}`);
  return found;
};

describe('the address the Issues screen had', () => {
  test('lands on the items with no project, in place of itself, so Back does not return to it', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { path: '/w/acme/issues' },
    );
    expect(view.world.history.stack).toEqual(['/w/acme/projects/none']);
    // Through the old address the items are read only after it is replaced, a few turns later than on a direct visit: on a
    // busy runner, after `visit` has settled. Waited for, as a person would.
    await waitFor(() => {
      expect(rowOf(view, 'Item 1')).toBeDefined();
    });
    expect(view.getByRole('heading', { level: 1, name: 'No project' })).toBeDefined();
    view.unmount();
  });
});

describe('the items with no project, drawn as a project', () => {
  test('says it is loading in the List’s shape while the items are on their way', async () => {
    const view = await visit({ workItems: () => new Promise<WorkItemPage>(() => undefined) });
    expect(view.getByText('Loading the project')).toBeDefined();
    view.unmount();
  });

  test('is a project’s List: rows with the status their state stands for and no key, the head’s counts, no old table, and nothing for axe', async () => {
    const view = await visit({
      workItems: () =>
        Promise.resolve(
          page([
            anItem(2, { state: 'done', title: 'Faturayı gönder' }),
            anItem(1, { title: 'Çay al' }),
          ]),
        ),
    });
    const main = view.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: 'No project' })).toBeDefined();
    expect(main.textContent).toContain('2 items');
    expect(main.textContent).toContain('1 open');
    expect(within(main).getByRole('treegrid')).toBeDefined();
    expect(rows(view)).toHaveLength(2);
    expect(
      within(rowOf(view, 'Çay al')).getByRole('button', { name: /^Status of Çay al/ }).textContent,
    ).toContain('To do');
    expect(
      within(rowOf(view, 'Faturayı gönder')).getByRole('button', {
        name: /^Status of Faturayı gönder/,
      }).textContent,
    ).toContain('Done');
    // No key is made up for an item that has none, and the old screen's table, boxes and pencils are gone.
    expect(main.textContent).not.toMatch(/-1\b/);
    expect(main.querySelector('table')).toBeNull();
    // Its rows' boxes choose rows, as a project's do: none marks an item done.
    expect(within(main).queryByRole('button', { name: /^Edit/ })).toBeNull();
    // No project's own add line makes its items: a row's quick add has no project to make one in.
    expect(
      within(main).queryByRole('button', { name: /^Add (sub-item|item beside it)$/ }),
    ).toBeNull();
    expect(within(main).getByRole('link', { name: 'Board' })).toBeDefined();
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('every page of the list is read, so the List holds all of them', async () => {
    const asked: (string | undefined)[] = [];
    const view = await visit({
      workItems: (_workspace, query) => {
        asked.push(query?.before);
        return Promise.resolve(
          query?.before === undefined
            ? page([anItem(3), anItem(2)], anItem(2).id)
            : page([anItem(1)]),
        );
      },
    });
    expect(asked).toEqual([undefined, anItem(2).id]);
    expect(rows(view)).toHaveLength(3);
    view.unmount();
  });

  test('an empty list invites the first item, in Turkish too', async () => {
    const english = await visit({ workItems: () => Promise.resolve(page([])) });
    expect(english.getByText('No items yet')).toBeDefined();
    expect(english.getByText(/^Add an item that belongs to no project/)).toBeDefined();
    expect(
      within(english.getByRole('main')).getAllByRole('button', { name: 'New item' }).length,
    ).toBeGreaterThan(0);
    english.unmount();
    const turkish = await visit({ workItems: () => Promise.resolve(page([])) }, { locale: 'tr' });
    expect(turkish.getByRole('heading', { level: 1, name: 'Projesiz' })).toBeDefined();
    expect(turkish.getByText('Henüz iş yok')).toBeDefined();
    turkish.unmount();
  });

  test('a list the server will not give says so and can be asked again', async () => {
    let asked = 0;
    const view = await visit({
      workItems: () => {
        asked += 1;
        return asked === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
          : Promise.resolve(page([anItem(1)]));
      },
    });
    expect(view.getByText('The project could not be loaded')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(rowOf(view, 'Item 1')).toBeDefined();
    view.unmount();
  });

  test('C opens the add row; its item is sent with its title alone, and said by it, as it has no key', async () => {
    const here = world([anItem(1)]);
    const view = await visit(here.api);
    await person().keyboard('c');
    await settle();
    await person().keyboard('Süt al{Enter}');
    await settle();
    expect(here.created).toEqual([{ title: 'Süt al' }]);
    expect(rowOf(view, 'Süt al')).toBeDefined();
    expect(view.getByText('“Süt al” added')).toBeDefined();
    view.unmount();
  });

  test('New item makes an item in no project, with no type or project sent, and the List shows it', async () => {
    const here = world([anItem(1)]);
    const view = await visit(here.api);
    await person().click(within(view.getByRole('main')).getByRole('button', { name: 'New item' }));
    // New item opens the dialog in full (D-385), on No project.
    const dialog = await view.findByRole('dialog', { name: 'New item' });
    expect(within(dialog).getByRole('button', { name: 'Project: No project' })).toBeDefined();
    await person().keyboard('Kargo kutuları{Enter}');
    await settle();
    expect(here.created).toEqual([{ title: 'Kargo kutuları' }]);
    expect(rowOf(view, 'Kargo kutuları')).toBeDefined();
    view.unmount();
  });

  test('a status is sent as the state it stands for, guarded by the row’s time, and the row follows; and back again', async () => {
    const here = world([anItem(1)]);
    const view = await visit(here.api);
    await person().click(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }),
    );
    await person().click(await view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(here.updated).toEqual([
      {
        itemId: anItem(1).id,
        request: { state: 'done', expectedUpdatedAt: anItem(1).updatedAt },
      },
    ]);
    expect(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }).textContent,
    ).toContain('Done');
    await person().click(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }),
    );
    await person().keyboard('1');
    await settle();
    expect(here.updated.at(-1)).toEqual({
      itemId: anItem(1).id,
      request: { state: 'open', expectedUpdatedAt: '2026-12-01T09:00:00.000Z' },
    });
    view.unmount();
  });

  test('a row’s Copy link copies the item’s own address, as its card and its panel do', async () => {
    const here = world([anItem(1)]);
    const view = await visit(here.api);
    await person().click(within(rowOf(view, 'Item 1')).getByRole('button', { name: 'Copy link' }));
    await settle();
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}${itemHref('acme', anItem(1).id)}`,
    );
    view.unmount();
  });

  test('a change that is no status, a new title, is sent as it is, guarded the same, and the row follows', async () => {
    const here = world([anItem(1)]);
    const view = await visit(here.api, { path: `/w/acme/projects/none?item=${anItem(1).id}` });
    const panel = view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    const title = within(panel).getByRole('textbox', { name: 'Title' });
    await person().clear(title);
    await person().type(title, 'Kargo kutuları{Enter}');
    await settle();
    expect(here.updated).toEqual([
      {
        itemId: anItem(1).id,
        request: { title: 'Kargo kutuları', expectedUpdatedAt: anItem(1).updatedAt },
      },
    ]);
    expect(rowOf(view, 'Kargo kutuları')).toBeDefined();
    view.unmount();
  });

  test('an item the server answers as already in a project leaves the list, which holds only what has none', async () => {
    let reads = 0;
    const view = await visit({
      // The list read again after the change is held, so only the answer can take the row away.
      workItems: () =>
        reads++ === 0
          ? Promise.resolve(page([anItem(1), anItem(2)]))
          : new Promise(() => undefined),
      updateWorkItem: (_workspace, itemId) =>
        Promise.resolve({
          ...anItem(1, {
            projectId: '0199155c-8100-7b7f-8c11-2a4d3f9e1b71',
            typeId: '0199155c-9100-7b7f-8c11-2a4d3f9e1b70',
            statusId: '0199155c-9200-7b7f-8c11-2a4d3f9e1b70',
            number: 7,
          }),
          id: itemId,
          previousUpdatedBy: null,
        } satisfies ChangedWorkItem),
    });
    await person().click(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }),
    );
    await person().click(await view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    const left = rows(view);
    expect(left).toHaveLength(1);
    expect(left[0]?.textContent).toContain('Item 2');
    view.unmount();
  });

  test('a change met by a write of somebody else’s is read again as the list draws it, and sent again over what is there', async () => {
    let asked = 0;
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1)])),
      workItem: () => Promise.resolve(anItem(1, { title: 'Başkasının başlığı' })),
      updateWorkItem: () => {
        asked += 1;
        return asked === 1
          ? Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'changed'))
          : Promise.resolve({
              ...anItem(1, { title: 'Başkasının başlığı', state: 'done' }),
              previousUpdatedBy: null,
            } satisfies ChangedWorkItem);
      },
    });
    await person().click(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }),
    );
    await person().click(await view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(asked).toBe(2);
    const row = rowOf(view, 'Başkasının başlığı');
    expect(
      within(row).getByRole('button', { name: /^Status of Başkasının başlığı/ }).textContent,
    ).toContain('Done');
    view.unmount();
  });

  test('many changed from the bar, met by a write of somebody else’s: the list’s pages are read again and it is sent over what is there', async () => {
    const LATER = '2026-12-02T09:00:00.000Z';
    let theirs = false;
    const asked: ChangeWorkItemsRequest['changes'][] = [];
    const view = await visit({
      workItems: () =>
        Promise.resolve(
          page([
            anItem(1, theirs ? { title: 'Başkasının başlığı', updatedAt: LATER } : {}),
            anItem(2),
          ]),
        ),
      changeWorkItems: (_workspace, { changes }) => {
        asked.push(changes);
        const first = asked.length === 1;
        theirs = true;
        return Promise.resolve({
          results: changes.map(({ itemId }) =>
            first && itemId === anItem(1).id
              ? {
                  itemId,
                  outcome: 'refused' as const,
                  error: { code: 'WORK_ITEM_CHANGED' as const, message: 'changed' },
                }
              : { itemId, outcome: 'changed' as const, updatedAt: LATER },
          ),
        });
      },
    });
    rowOf(view, 'Item 1').focus();
    await person().keyboard('{Control>}a{/Control}');
    await settle();
    const bar = view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    const statuses = await view.findByRole('group', { name: 'Status' });
    await person().click(within(statuses).getByRole('menuitemradio', { name: /Done/ }));
    await settle();
    // A status is sent as the state it stands for; the second time only what was met, by the time of what is there now.
    expect(
      asked.map((changes) => changes.map(({ expectedUpdatedAt, set }) => [expectedUpdatedAt, set])),
    ).toEqual([
      [
        [anItem(1).updatedAt, { state: 'done' }],
        [anItem(2).updatedAt, { state: 'done' }],
      ],
      [[LATER, { state: 'done' }]],
    ]);
    view.unmount();
  });

  test('a refused change moves the row back and says why beside it', async () => {
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1)])),
      updateWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
    });
    await person().click(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }),
    );
    await person().click(await view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(
      within(rowOf(view, 'Item 1')).getByRole('button', { name: /^Status of Item 1/ }).textContent,
    ).toContain('To do');
    view.unmount();
  });

  test('the Board has the two columns, To do and Done, in Turkish Yapılacak and Bitti', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1), anItem(2, { state: 'done' })])) },
      { path: '/w/acme/projects/none?view=board' },
    );
    const columns = [...view.getByRole('main').querySelectorAll('[data-board-column]')];
    const heads = columns.map((column) => column.querySelector('header')?.textContent ?? '');
    expect(heads).toHaveLength(2);
    expect(heads[0]).toContain('To do');
    expect(heads[1]).toContain('Done');
    view.unmount();
    const turkish = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { path: '/w/acme/projects/none?view=board', locale: 'tr' },
    );
    const named = [...turkish.getByRole('main').querySelectorAll('[data-board-column] header')].map(
      (header) => header.textContent,
    );
    expect(named).toHaveLength(2);
    expect(named[0]).toContain('Yapılacak');
    expect(named[1]).toContain('Bitti');
    turkish.unmount();
  });

  test('a guest sees the List and changes nothing: no New item, no status menu to choose from', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { role: 'guest' },
    );
    const main = view.getByRole('main');
    expect(rowOf(view, 'Item 1')).toBeDefined();
    expect(within(main).queryByRole('button', { name: 'New item' })).toBeNull();
    view.unmount();
  });

  test('an item opens in the panel, which offers no sub-item and no place under another item', async () => {
    const here = world([anItem(1), anItem(2)]);
    const view = await visit(here.api, { path: `/w/acme/projects/none?item=${anItem(1).id}` });
    const panel = view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    expect(within(panel).getAllByText('Item 1').length).toBeGreaterThan(0);
    expect(within(panel).queryByRole('button', { name: /Add sub-item/ })).toBeNull();
    await person().click(within(panel).getByRole('button', { name: 'More' }));
    expect(view.queryByRole('menuitem', { name: /Move under/ })).toBeNull();
    view.unmount();
  });

  test('an item moved into a project from its panel is said as moved, with its type and status there; the list stays, without it', async () => {
    const landed = anItem(1, { projectId: OTHER_PROJECT_ID, typeId: TASK, statusId: TODO });
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1), anItem(2)])),
        workItem: () => Promise.resolve(landed),
        updateWorkItem: () => Promise.resolve({ ...landed, previousUpdatedBy: null }),
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...ROW, projectId: OTHER_PROJECT_ID, name: 'Depo taşınması' }],
            noProjectCount: 2,
            myOpenCount: 0,
          }),
        project: () =>
          Promise.resolve({ ...PROJECT, id: OTHER_PROJECT_ID, name: 'Depo taşınması' }),
      },
      { path: `/w/acme/projects/none?item=${landed.id}` },
    );
    const panel = view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    await person().click(within(panel).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to project…' }));
    await person().click(view.getByRole('menuitem', { name: 'Depo taşınması' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
    expect(await view.findByText('Moved to Depo taşınması, as Task in To do.')).toBeDefined();
    expect(view.container.querySelector('[data-item-panel]')).toBeNull();
    view.unmount();
  });

  test('an item on its way to a project stays in its panel here, though the list is read again without it, and is not followed there', async () => {
    const landed = anItem(1, { projectId: OTHER_PROJECT_ID, typeId: TASK, statusId: TODO });
    let held = [anItem(1), anItem(2)];
    let arrive: () => void = () => undefined;
    const view = await visit(
      {
        workItems: () => Promise.resolve(page(held)),
        workItem: () => Promise.resolve(landed),
        updateWorkItem: () =>
          new Promise((resolve) => {
            arrive = (): void => {
              resolve({ ...landed, previousUpdatedBy: null });
            };
          }),
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...ROW, projectId: OTHER_PROJECT_ID, name: 'Depo taşınması' }],
            noProjectCount: 2,
            myOpenCount: 0,
          }),
        project: () =>
          Promise.resolve({ ...PROJECT, id: OTHER_PROJECT_ID, name: 'Depo taşınması' }),
      },
      { path: `/w/acme/projects/none?item=${landed.id}` },
    );
    const panelOf = (): HTMLElement | null =>
      view.container.querySelector<HTMLElement>('[data-item-panel]');
    const panel = panelOf();
    if (panel === null) throw new Error('no panel');
    await person().click(within(panel).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to project…' }));
    await person().click(view.getByRole('menuitem', { name: 'Depo taşınması' }));
    held = [anItem(2)];
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(view.container.querySelectorAll('[data-item-row]')).toHaveLength(1);
    expect(panelOf()).not.toBeNull();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${landed.id}`);
    arrive();
    expect(await view.findByText('Moved to Depo taşınması, as Task in To do.')).toBeDefined();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
    expect(panelOf()).toBeNull();
    view.unmount();
  });
});

describe('an item a link opens', () => {
  const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b70';

  test('in a project, past the first page, it opens on its project’s screen with the item in the panel, the address replaced', async () => {
    const far = anItem(183, { projectId: PROJECT, title: 'Legal approval' });
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => Promise.resolve(far),
      },
      { path: `/w/acme/projects/none?item=${far.id}` },
    );
    // In place of the No project address, so Back does not land on a screen that says the item has no project.
    expect(view.world.history.stack).toEqual([`/w/acme/projects/p/${PROJECT}?item=${far.id}`]);
    view.unmount();
  });

  test('an address that points at a comment keeps it through the move to the item’s project (D-395)', async () => {
    const far = anItem(183, { projectId: PROJECT, title: 'Legal approval' });
    const comment = '0199155c-9009-7b7f-8c11-2a4d3f9e1b70';
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => Promise.resolve(far),
      },
      { path: `/w/acme/projects/none?item=${far.id}&comment=${comment}` },
    );
    expect(view.world.history.stack).toEqual([
      `/w/acme/projects/p/${PROJECT}?item=${far.id}&comment=${comment}`,
    ]);
    view.unmount();
  });

  test('one that is gone, or out of reach, is said, and the address forgets it; the List stays', async () => {
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
      },
      { path: `/w/acme/projects/none?item=${anItem(9).id}` },
    );
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
    expect(document.body.textContent).toContain('That item isn’t in this project');
    expect(rowOf(view, 'Item 1')).toBeDefined();
    view.unmount();
  });

  test('an address whose item is not an id opens nothing and asks for nothing', async () => {
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => {
          throw new Error('asked for a malformed id');
        },
      },
      { path: '/w/acme/projects/none?item=not-an-id' },
    );
    expect(view.queryByRole('complementary', { name: /Item/ })).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
    view.unmount();
  });
});

describe('where the server does not run the module', () => {
  test('the address is not found and nothing of projects is asked for, drawn or offered', async () => {
    const view = await visit(
      {
        // The test's own double: a call to it fails the test by name.
        workItems: () => {
          throw new Error('asked for work items on a server that does not run them');
        },
      },
      { modules: ['chat'] },
    );
    expect(view.queryByRole('heading', { level: 1, name: 'No project' })).toBeNull();
    expect(view.queryByRole('link', { name: 'Projects' })).toBeNull();
    view.unmount();
  });

  test('the rail offers it where it runs, beside chat or alone', async () => {
    for (const modules of [['chat', 'projects'], ['projects']] as const) {
      const view = await visit({ workItems: () => Promise.resolve(page([])) }, { modules });
      // The rail's door, and on this screen the head's way back to Projects too.
      expect(view.getAllByRole('link', { name: 'Projects' }).length).toBeGreaterThan(0);
      view.unmount();
    }
  });
});

describe('the module’s other addresses and the opened item’s ends', () => {
  test('an item’s own address goes on to where it lives: one with no project to No project with it open, the address replaced', async () => {
    const loose = anItem(4);
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1), loose])),
        workItem: () => Promise.resolve(loose),
      },
      { path: `/w/acme/projects/i/${loose.id}` },
    );
    await settle();
    expect(view.world.history.stack).toEqual([`/w/acme/projects/none?item=${loose.id}`]);
    view.unmount();
  });

  test('an item’s own address sends one in a project to that project with it open; one gone says so with the way back; a failure can be asked again', async () => {
    const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b72';
    const placed = anItem(5, { projectId: PROJECT });
    const inProject = await visit(
      { workItem: () => Promise.resolve(placed) },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    expect(inProject.world.history.stack).toEqual([
      `/w/acme/projects/p/${PROJECT}?item=${placed.id}`,
    ]);
    inProject.unmount();

    const gone = await visit(
      { workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')) },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    expect(gone.getByText(/This item is no longer available\./).getAttribute('role')).toBe(
      'status',
    );
    await person().click(gone.getByRole('link', { name: 'Back to the overview' }));
    await settle();
    expect(gone.world.history.stack.at(-1)).toBe('/w/acme/projects');
    gone.unmount();

    let asked = 0;
    const failed = await visit(
      {
        workItem: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(
                new ApiError(
                  500,
                  'INTERNAL',
                  'down',
                  {},
                  undefined,
                  [],
                  null,
                  null,
                  null,
                  null,
                  null,
                  '7f3a21c9-5d1e-4b8a-9c2f-0a1b2c3d4e5f',
                ),
              )
            : Promise.resolve(placed);
        },
      },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    // The Projects error state, as every other Projects screen says one (D-441): ours, Retry the primary, its Request ID.
    expect(failed.getByRole('heading', { name: 'The item could not be loaded' })).toBeDefined();
    expect(failed.getByText(/Something went wrong on our side\./)).toBeDefined();
    expect(failed.getByRole('button', { name: 'Retry' }).className).toContain('bg-primary');
    expect(failed.getByRole('button', { name: /^Request ID 7f3a21c9/ })).toBeDefined();
    // The failure takes the focus the waiting panel may have held, so the keyboard starts on the page that says it.
    expectFocusOn(failed.getByRole('heading', { level: 1, name: 'Opened item' }));
    await person().click(failed.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(2);
    expect(failed.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${PROJECT}?item=${placed.id}`,
    );
    failed.unmount();
  });

  test('on a phone, an item’s own address waits in a dialog that Escape leaves for the Overview, so a read that hangs holds no keyboard (WCAG 2.1.2)', async () => {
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
      const hanging = await visit(
        { workItem: () => new Promise<never>(() => undefined) },
        { path: `/w/acme/projects/i/${anItem(5).id}` },
      );
      await settle();
      const waiting = hanging.getByRole('dialog', { name: 'Loading the item' });
      expectFocusOn(waiting);
      await person().keyboard('{Escape}');
      await settle();
      expect(hanging.world.history.stack.at(-1)).toBe('/w/acme/projects');
      hanging.unmount();
    } finally {
      window.matchMedia = real;
      document.documentElement.style.removeProperty('--size-phone');
    }
  });

  test('New project’s address opens its dialog over the Overview, and closing it leaves the Overview, the address replaced', async () => {
    const view = await visit(
      {},
      {
        path: '/w/acme/projects/new',
      },
    );
    await settle();
    const dialog = view.getByRole('dialog');
    await person().keyboard('{Escape}');
    await settle();
    expect(dialog.isConnected).toBe(false);
    expect(view.world.history.stack).toEqual(['/w/acme/projects']);
    view.unmount();
  });

  test('on the Overview, an item of a project no longer in use says so; one that failed to load is asked for again', async () => {
    const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b71';
    const far = anItem(7, { projectId: PROJECT, title: 'Eski iş' });
    const view = await visit(
      { workItem: () => Promise.resolve(far) },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    expect(view.getByRole('region', { name: /Opened item/ }).textContent).toContain(
      'In a project that is no longer in use',
    );
    view.unmount();

    const inUse = await visit(
      {
        workItem: () => Promise.resolve(far),
        projectOverview: () =>
          Promise.resolve({
            rows: [
              {
                projectId: PROJECT,
                name: 'Gebze deposu',
                leadId: null,
                health: 'on_track',
                reason: null,
                stage: null,
                stageDueOn: null,
                dueOn: null,
                date: null,
                daysOver: null,
                openItems: 1,
                overdueItems: 0,
                totalItems: 1,
                doneItems: 0,
                containerItems: 0,
                finishedAt: null,
              },
            ],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
      },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    expect(inUse.getByRole('region', { name: /Opened item/ }).textContent).toContain(
      'Project: Gebze deposu',
    );
    inUse.unmount();

    let asked = 0;
    const retried = await visit(
      {
        workItem: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : Promise.resolve(far);
        },
      },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    const section = retried.getByRole('region', { name: /Opened item/ });
    expect(section.textContent).toContain('The item could not be loaded');
    // Said in its section as every Projects failure is (D-441): ours, not a card within the section; Retry beside New project
    // is the secondary.
    expect(section.textContent).toContain('Something went wrong on our side.');
    expect(within(section).getByRole('heading', { level: 3 }).textContent).toBe(
      'The item could not be loaded',
    );
    expect(within(section).getByRole('button', { name: 'Retry' }).className).not.toContain(
      'bg-primary',
    );
    await person().click(within(section).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(2);
    expect(retried.getByRole('region', { name: /Opened item/ }).textContent).toContain('Eski iş');
    retried.unmount();
  });

  test('on the Overview, an opened item that is gone is said with focus on the words, and Close leaves the address without it', async () => {
    const view = await visit(
      { workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')) },
      { path: `/w/acme/projects?item=${anItem(7).id}` },
    );
    await settle();
    const section = view.getByRole('region', { name: /Opened item/ });
    const note = within(section).getByRole('status');
    expect(note.textContent).toContain('This item is no longer available.');
    expectFocusOn(note);
    await person().click(within(note).getByRole('button', { name: 'Close' }));
    await settle();
    expect(view.queryByRole('region', { name: /Opened item/ })).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    view.unmount();
  });

  test('on the Overview, an opened item that is in the trash says so, and Close leaves the address without it', async () => {
    const trashed = inTrash(anItem(7).id);
    const view = await visit(
      {
        workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
        trashedItem: () => Promise.resolve(trashed),
      },
      { path: `/w/acme/projects?item=${anItem(7).id}` },
    );
    await settle();
    const section = view.getByRole('region', { name: /Opened item/ });
    expect(section.textContent).toContain(`“${trashed.entry.title}” is in the trash`);
    await person().click(within(section).getByRole('button', { name: 'Close' }));
    await settle();
    expect(view.queryByRole('region', { name: /Opened item/ })).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    view.unmount();
  });

  test('on the Overview, deleting the opened item says which one went, with Undo', async () => {
    const opened = anItem(8, { title: 'Kırşehir sevkiyatı' });
    const view = await visit(
      {
        workItem: () => Promise.resolve(opened),
        deleteWorkItem: () => Promise.resolve({ deletionId: opened.id, subItems: 0 }),
      },
      { path: `/w/acme/projects?item=${opened.id}` },
    );
    const section = view.getByRole('region', { name: /Opened item/ });
    await person().click(
      within(section).getByRole('button', { name: 'Delete Kırşehir sevkiyatı' }),
    );
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(
      view.getByRole('button', { name: 'Undo' }).closest('[data-toast]')?.textContent,
    ).toContain('Kırşehir sevkiyatı');
    view.unmount();
  });

  test('on the Overview, a title of the opened item edited down to spaces is said as it is typed, before Save', async () => {
    const opened = anItem(9, { title: 'Ölçüm' });
    const updated: UpdateWorkItemRequest[] = [];
    const view = await visit(
      {
        workItem: () => Promise.resolve(opened),
        updateWorkItem: (_workspace, _itemId, request) => {
          updated.push(request);
          return Promise.resolve({ ...opened, previousUpdatedBy: null });
        },
      },
      { path: `/w/acme/projects?item=${opened.id}` },
    );
    const section = view.getByRole('region', { name: /Opened item/ });
    await person().click(within(section).getByRole('button', { name: 'Edit Ölçüm' }));
    await settle();
    const field = within(section).getByRole('textbox', { name: 'Title' });
    await person().clear(field);
    await person().type(field, '   ');
    await settle();
    expect(section.textContent).toContain(
      'This title is only spaces. Write something people can see.',
    );
    expect(updated).toEqual([]);
    view.unmount();
  });

  test('a Markdown description edited here is sent as its Markdown, so it is never read as plain words (audit 2 M1)', async () => {
    const opened = anItem(9, { title: 'Ölçüm', body: 'Üç **teklif**', bodyFormat: 'markdown' });
    const updated: UpdateWorkItemRequest[] = [];
    const view = await visit(
      {
        workItem: () => Promise.resolve(opened),
        updateWorkItem: (_workspace, _itemId, request) => {
          updated.push(request);
          return Promise.resolve({ ...opened, previousUpdatedBy: null });
        },
      },
      { path: `/w/acme/projects?item=${opened.id}` },
    );
    const section = view.getByRole('region', { name: /Opened item/ });
    await person().click(within(section).getByRole('button', { name: 'Edit Ölçüm' }));
    await settle();
    await person().type(within(section).getByRole('textbox', { name: 'Details' }), ' topla');
    await person().click(within(section).getByRole('button', { name: 'Save' }));
    await settle();
    expect(updated).toEqual([{ body: 'Üç **teklif** topla', bodyFormat: 'markdown' }]);
    view.unmount();
  });
});
