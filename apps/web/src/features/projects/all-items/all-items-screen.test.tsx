/**
 * The Overview's Items as a person meets it (#2386): the items of every project read page by page, the filter and the open item
 * in the address, the workspace's saved views with what each person may do with them, the item's panel over the list, and the
 * states: loading, empty, no match, failed, a page that cannot be had, a view taken away.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  AllItemsQuery,
  MeResponse,
  UpdateWorkspaceViewRequest,
  WorkItem,
  WorkItemPage,
  WorkspaceView,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { projectChanged } from '../../../data/project-cache';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { installInView, type InView } from '../../../testing/in-view';
import { expectFocusOn } from '../../../testing/focus';
import { IDS, WHEN, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import {
  MEMBERS,
  PROJECT,
  PROJECT_ID,
  ROW,
  TASK,
  TODO,
  clearToasts,
  id,
  item,
  must,
  recordOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

// Everything drawn is in view, unless a test says otherwise.
let inView: InView;
beforeEach(() => {
  inView = installInView();
});

afterEach(async () => {
  inView.restore();
  await clearToasts();
  localStorage.clear();
});

const record = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  ...recordOf(item(n, { statusId: TODO, typeId: TASK })),
  projectId: PROJECT_ID,
  title: `Madde ${String(n)}`,
  ...over,
});

const view = (n: number, over: Partial<WorkspaceView> = {}): WorkspaceView => ({
  id: id(600 + n),
  name: `Görünüm ${String(n)}`,
  kind: 'list',
  visibility: 'shared',
  createdBy: IDS.alice,
  position: n,
  definition: { v: 1, filter: { priorities: ['urgent'] }, sort: 'created' },
  createdAt: WHEN,
  updatedAt: WHEN,
  ...over,
});

interface Asked {
  readonly filter?: string | undefined;
  readonly only?: string | undefined;
  readonly sort?: string | undefined;
  readonly after?: string | undefined;
}

const pageOf = (data: readonly WorkItem[], nextCursor: string | null = null): WorkItemPage => ({
  data: [...data],
  nextCursor,
  blocked: {},
});

const visit = async ({
  path = '?view=items',
  pages = (): WorkItemPage => pageOf([record(1), record(2)]),
  views = [],
  role = 'owner',
  guest = false,
  over = {},
}: {
  readonly path?: string;
  readonly pages?: (asked: Asked) => WorkItemPage | Promise<WorkItemPage>;
  readonly views?: readonly WorkspaceView[];
  readonly role?: 'owner' | 'member';
  readonly guest?: boolean;
  readonly over?: Partial<Api>;
} = {}): Promise<Visit> => {
  await Promise.all([
    import('./all-items-view'),
    import('./opened-over-list'),
    import('../item-panel'),
  ]);
  const asked: Asked[] = [];
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role,
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  const rendered = await renderApp(<Outlet />, {
    path: `/w/acme/projects${path}`,
    api: aSignedInApi({
      me: () => Promise.resolve(me),
      members: () => Promise.resolve([...MEMBERS]),
      projectOverview: () => Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: 1 }),
      projects: () => Promise.resolve({ data: [], nextCursor: null }),
      project: () => Promise.resolve(PROJECT),
      projectSnapshot: () =>
        Promise.resolve({
          projectId: PROJECT_ID,
          items: [item(1), item(2)],
          links: [],
          linkedItems: [],
        }),
      projectViews: () => Promise.resolve({ views: [], defaults: { project: null, mine: null } }),
      allItems: async (_workspace, query: AllItemsQuery) => {
        asked.push(query);
        return await pages(query);
      },
      workspaceViews: () => Promise.resolve({ views: [...views] }),
      workItem: (_workspace, itemId) =>
        Promise.resolve(record(itemId === id(2) ? 2 : 1, { id: itemId })),
      itemReminders: (_workspace, itemId) => Promise.resolve({ itemId, reminders: [] }),
      itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
      itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
      recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
      itemFollow: () => Promise.resolve({ following: false }),
      ideaOfWorkItem: () => Promise.resolve(null),
      ...over,
    }),
  });
  await settle();
  await settle();
  const main = (): HTMLElement => rendered.getByRole('main');
  const here = (): string => rendered.world.history.stack.at(-1) ?? '';
  const titles = (): string[] =>
    [...main().querySelectorAll('[data-item-row]')].map(
      (row) => /Madde \d+/.exec(row.textContent)?.[0] ?? '',
    );
  return { view: rendered, main, here, titles, asked };
};

interface Visit {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly main: () => HTMLElement;
  readonly here: () => string;
  readonly titles: () => string[];
  readonly asked: readonly Asked[];
}

const lede = (at: Visit): string => must(at.main().querySelector('[data-d="sub"]')).textContent;

const openViews = async (at: Visit): Promise<HTMLElement> => {
  await person().click(within(at.main()).getByRole('button', { name: /^View / }));
  await settle();
  return at.view.getByRole('menu');
};

const items = (menu: HTMLElement): string[] =>
  [...menu.querySelectorAll('[role^="menuitem"]')].map((each) =>
    each.textContent.trim().replace('…', ''),
  );

describe('the list', () => {
  test('lists what the server read and says how many once it has read all of it', async () => {
    const at = await visit();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
    expect(lede(at)).toBe('In 1 active project, 2 open items, by due date');
    expect(at.asked[0]).toMatchObject({ filter: '{"hideFinished":true}', sort: 'due' });
    await expectNoAxeViolations(at.view.container);
  });

  test('asks for the next page, lists an item once though two pages hold it, and counts only then', async () => {
    let arrive: (page: WorkItemPage) => void = () => undefined;
    const second = new Promise<WorkItemPage>((resolve) => {
      arrive = resolve;
    });
    const at = await visit({
      pages: (asked) =>
        asked.after === undefined ? pageOf([record(1), record(2)], 'next') : second,
    });
    expect(lede(at)).toBe('Open items of 1 active project, by due date');
    expect(within(at.main()).getByText('Loading more items')).toBeDefined();
    await act(async () => {
      arrive(pageOf([record(2), record(3)]));
      await Promise.resolve();
    });
    await settle();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2', 'Madde 3']);
    expect(lede(at)).toBe('In 1 active project, 3 open items, by due date');
    expect(at.asked.map((each) => each.after)).toEqual([undefined, 'next']);
  });

  test('reads a further page only as the line after the last row comes into view', async () => {
    inView.restore();
    inView = installInView(() => false);
    const at = await visit({
      pages: (asked) =>
        asked.after === undefined ? pageOf([record(1)], 'next') : pageOf([record(2)]),
    });
    expect(at.asked).toHaveLength(1);
    await inView.bring(must(at.main().querySelector('[data-more] [role="gridcell"]')));
    await settle();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
    expect(at.asked).toHaveLength(2);
  });

  test('keeps the rows read when a further page fails, says so and reads it again on Retry', async () => {
    let fails = true;
    const at = await visit({
      pages: (asked) => {
        if (asked.after === undefined) return pageOf([record(1)], 'next');
        if (fails) throw new ApiError(500, 'INTERNAL', 'No.');
        return pageOf([record(2)]);
      },
    });
    await waitFor(
      () => {
        expect(within(at.main()).getByRole('alert')).toBeDefined();
      },
      { timeout: 8000 },
    );
    expect(at.titles()).toEqual(['Madde 1']);
    fails = false;
    await person().click(within(at.main()).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
  });

  test('says an empty workspace apart from a filter nothing matches, and clears the filter', async () => {
    const empty = await visit({ pages: () => pageOf([]) });
    expect(within(empty.main()).getByText('No open items')).toBeDefined();
    empty.view.unmount();
    const narrowed = await visit({
      path: '?view=items&priority=urgent',
      pages: (asked) =>
        asked.filter?.includes('urgent') === true ? pageOf([]) : pageOf([record(1)]),
    });
    await person().click(within(narrowed.main()).getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(narrowed.here()).not.toContain('priority');
    expect(narrowed.titles()).toEqual(['Madde 1']);
  });

  test('asks the server by the address, and names the filter on its chip', async () => {
    const at = await visit({ path: `?view=items&in=${PROJECT_ID}&sort=created` });
    expect(JSON.parse(at.asked[0]?.filter ?? '')).toEqual({
      hideFinished: true,
      projects: [PROJECT_ID],
    });
    expect(at.asked[0]?.sort).toBe('created');
    expect(
      within(at.main()).getByRole('button', { name: `Project ${PROJECT.name}` }),
    ).toBeDefined();
  });
});

describe('an item', () => {
  test('opens over the list where the view is the remembered one and the address names none', async () => {
    localStorage.setItem('purlay.projects.overview.view', JSON.stringify('items'));
    const at = await visit({ path: '' });
    fireEvent.click(must(at.main().querySelector<HTMLElement>(`[data-item="${id(2)}"]`)));
    await settle();
    await settle();
    expect(at.here()).toBe(`/w/acme/projects?view=items&item=${id(2)}`);
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
  });

  test('opens in its panel over the list, named in the address, and gives the focus back on closing', async () => {
    const at = await visit();
    const row = (): HTMLElement =>
      must(at.main().querySelector<HTMLElement>(`[data-item="${id(2)}"]`));
    fireEvent.click(row());
    await settle();
    await settle();
    expect(at.here()).toContain('view=items');
    expect(at.here()).toContain(`item=${id(2)}`);
    const panel = (): HTMLElement | null =>
      at.view.container.ownerDocument.querySelector('[data-item-panel]');
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });
    await person().click(within(must(panel())).getByRole('button', { name: 'Close' }));
    // The panel leaves with its motion, which the test's page does not play.
    const leaving = panel();
    if (leaving !== null) fireEvent.animationEnd(leaving);
    await waitFor(() => {
      expect(at.here()).not.toContain('item=');
    });
    await waitFor(() => {
      expectFocusOn(row());
    });
  });
});

describe('saved views', () => {
  test('shows a chosen view by its own filter and order', async () => {
    const at = await visit({ views: [view(1)] });
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Görünüm 1' }));
    await settle();
    expect(at.here()).toContain(`itemview=${view(1).id}`);
    expect(at.asked.at(-1)).toMatchObject({ filter: '{"priorities":["urgent"]}', sort: 'created' });
  });

  test('says a view the address names that is gone, and shows the open items', async () => {
    const at = await visit({ path: `?view=items&itemview=${id(699)}` });
    await waitFor(() => {
      expect(at.here()).not.toContain('itemview');
    });
    expect(at.view.getByText('That view is no longer there.')).toBeDefined();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
  });

  test('keeps a change with the version it was made on, and reads the views again when another came first', async () => {
    const sent: UpdateWorkspaceViewRequest[] = [];
    let reads = 0;
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}&priority=high`,
      views: [view(1)],
      over: {
        workspaceViews: () => {
          reads += 1;
          return Promise.resolve({ views: [view(1)] });
        },
        updateWorkspaceView: (_workspace, _id, request) => {
          sent.push(request);
          return Promise.reject(new ApiError(409, 'SAVED_VIEW_CHANGED', 'Changed.'));
        },
      },
    });
    const before = reads;
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: 'Save changes' }));
    await settle();
    expect(sent).toEqual([
      {
        definition: { v: 1, filter: { priorities: ['high'] }, sort: 'created' },
        expectedUpdatedAt: WHEN,
      },
    ]);
    expect(reads).toBeGreaterThan(before);
  });

  test('sends the part’s whole new order, and says so and reads again when it changed meanwhile', async () => {
    const sent: unknown[] = [];
    let reads = 0;
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}`,
      over: {
        workspaceViews: () => {
          reads += 1;
          return Promise.resolve({ views: [view(1), view(2)] });
        },
        reorderWorkspaceViews: (_workspace, request) => {
          sent.push(request);
          return Promise.reject(new ApiError(409, 'SAVED_VIEW_CHANGED', 'Changed.'));
        },
      },
    });
    const before = reads;
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await settle();
    expect(JSON.stringify(sent)).toContain(JSON.stringify([view(2).id, view(1).id]));
    // Once for the order it is made from, once again after the refusal.
    expect(reads).toBeGreaterThanOrEqual(before + 2);
    expect(at.view.getByText(/Someone changed this view meanwhile/)).toBeDefined();
  });

  test('offers a member nothing that changes a shared view another made', async () => {
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}`,
      views: [view(1, { createdBy: IDS.bob }), view(2, { createdBy: IDS.bob })],
      role: 'member',
    });
    const offered = items(await openViews(at));
    expect(offered).toContain('Save as a new view');
    for (const action of ['Rename', 'Delete view', 'Make personal', 'Move up', 'Move down'])
      expect(offered).not.toContain(action);
  });

  test('offers an owner to change and order it, but not to make another’s view personal', async () => {
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}`,
      views: [view(1, { createdBy: IDS.bob }), view(2, { createdBy: IDS.bob })],
    });
    const offered = items(await openViews(at));
    expect(offered).toContain('Rename');
    expect(offered).toContain('Move down');
    expect(offered).not.toContain('Make personal');
  });

  test('offers a guest the views to show and nothing that writes one', async () => {
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}`,
      views: [view(1)],
      guest: true,
      role: 'member',
    });
    const offered = items(await openViews(at));
    expect(offered).toContain('Görünüm 1');
    for (const action of ['Save as a new view', 'Rename', 'Delete view', 'Make personal'])
      expect(offered).not.toContain(action);
  });
});

const dialogName = async (at: Visit, action: RegExp, name: string): Promise<void> => {
  const menu = await openViews(at);
  await person().click(within(menu).getByRole('menuitem', { name: action }));
  await settle();
  const field = at.view.getByRole('textbox', { name: 'Name' });
  await person().clear(field);
  await person().type(field, name);
  await person().click(at.view.getByRole('button', { name: 'Save' }));
  await settle();
};

describe('writing a view', () => {
  test('saves what is shown as a new view, personal unless shared, and shows it', async () => {
    const views: WorkspaceView[] = [];
    const at = await visit({
      path: '?view=items&priority=high',
      over: {
        workspaceViews: () => Promise.resolve({ views: [...views] }),
        createWorkspaceView: (_workspace, request) => {
          const made = view(3, { ...request, createdBy: IDS.me });
          views.push(made);
          return Promise.resolve(made);
        },
      },
    });
    await dialogName(at, /^Save as a new view/, 'Yüksekler');
    expect(views[0]).toMatchObject({
      name: 'Yüksekler',
      visibility: 'personal',
      definition: { v: 1, filter: { priorities: ['high'], hideFinished: true }, sort: 'due' },
    });
    expect(at.here()).toContain(`itemview=${views[0]?.id ?? ''}`);
    expect(at.here()).not.toContain('priority=');
  });

  test('keeps the dialog open and says a name that is taken', async () => {
    const at = await visit({
      over: {
        createWorkspaceView: () =>
          Promise.reject(new ApiError(409, 'SAVED_VIEW_NAME_TAKEN', 'Taken.')),
      },
    });
    await dialogName(at, /^Save as a new view/, 'Acil');
    expect(at.view.getByText('There is already a view with this name.')).toBeDefined();
    expect(at.view.getByRole('textbox', { name: 'Name' })).toBeDefined();
  });

  test('renames with the version it was made on, and makes a shared view personal', async () => {
    const sent: unknown[] = [];
    const own = view(1, { createdBy: IDS.me });
    const at = await visit({
      path: `?view=items&itemview=${own.id}`,
      views: [own],
      over: {
        updateWorkspaceView: (_workspace, _id, request) => {
          sent.push(request);
          return Promise.resolve(own);
        },
        shareWorkspaceView: (_workspace, viewId, shared) => {
          sent.push({ viewId, shared });
          return Promise.resolve({ views: [own] });
        },
      },
    });
    await dialogName(at, /^Rename/, 'Yeni ad');
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: 'Make personal' }));
    await settle();
    expect(sent).toEqual([
      { name: 'Yeni ad', expectedUpdatedAt: WHEN },
      { viewId: own.id, shared: false },
    ]);
  });

  test('deletes the view shown after asking, and says nothing of it being gone', async () => {
    let views = [view(1)];
    const at = await visit({
      path: `?view=items&itemview=${view(1).id}`,
      over: {
        workspaceViews: () => Promise.resolve({ views }),
        deleteWorkspaceView: () => {
          views = [];
          return Promise.resolve();
        },
      },
    });
    // Toasts of earlier tests may still be on the page: put away first, so that none seen later is theirs.
    const gone = (): number => at.view.queryAllByText('That view is no longer there.').length;
    await clearToasts();
    await waitFor(() => {
      expect(gone()).toBe(0);
    });
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: /^Delete view/ }));
    await settle();
    await person().click(at.view.getByRole('button', { name: 'Delete view' }));
    await settle();
    await settle();
    expect(views).toEqual([]);
    expect(at.here()).not.toContain('itemview');
    expect(gone()).toBe(0);
  });

  test('drops the changes over a view on Reset', async () => {
    const at = await visit({ path: '?view=items&priority=high&sort=created' });
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: 'Reset' }));
    await settle();
    expect(at.here()).toBe('/w/acme/projects?view=items');
  });

  test('says that the views could not be read', async () => {
    const at = await visit({
      over: {
        workspaceViews: () => Promise.reject(new ApiError(500, 'INTERNAL', 'No.')),
      },
    });
    await waitFor(
      () => {
        expect(at.view.getByText('The saved views couldn’t load.')).toBeDefined();
      },
      { timeout: 8000 },
    );
  });
});

describe('what reaches the list from outside', () => {
  test('reads the list again as a project’s items change', async () => {
    let title = 'Madde 1';
    const at = await visit({ pages: () => pageOf([record(1, { title })]) });
    title = 'Madde 9';
    const session = aSession();
    await act(async () => {
      projectChanged(
        at.view.world.client,
        session.memberships[0]?.workspace.id ?? '',
        PROJECT_ID,
        'values',
      );
      await Promise.resolve();
    });
    await settle();
    await settle();
    expect(at.titles()).toEqual(['Madde 9']);
  });

  test('opens an item an address names over the list', async () => {
    const at = await visit({ path: `?view=items&item=${id(2)}` });
    await waitFor(() => {
      expect(at.view.container.ownerDocument.querySelector('[data-item-panel]')).not.toBeNull();
    });
    expect(at.here()).toBe(`/w/acme/projects?view=items&item=${id(2)}`);
  });

  test('gives the focus to the parent’s row as the panel of a sub-item the list does not hold closes', async () => {
    const at = await visit({
      path: `?view=items&item=${id(2)}`,
      pages: () => pageOf([record(1)]),
      over: {
        projectSnapshot: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            items: [item(1), item(2, { parentId: id(1) })],
            links: [],
            linkedItems: [],
          }),
      },
    });
    const panel = await waitFor(() =>
      must(at.view.container.ownerDocument.querySelector<HTMLElement>('[data-item-panel]')),
    );
    await settle();
    await person().click(within(panel).getByRole('button', { name: 'Close' }));
    fireEvent.animationEnd(panel);
    await waitFor(() => {
      expectFocusOn(must(at.main().querySelector<HTMLElement>(`[data-item="${id(1)}"]`)));
    });
  });

  test('says an item an address names cannot be opened, and leaves it out of the address', async () => {
    const at = await visit({
      path: `?view=items&item=${id(77)}`,
      over: {
        workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.')),
      },
    });
    await waitFor(
      () => {
        expect(at.here()).toBe('/w/acme/projects?view=items');
      },
      { timeout: 8000 },
    );
    expect(at.view.getByText('That item couldn’t be opened.')).toBeDefined();
  });

  test('leaves an address that opens a project to the projects’ own views', async () => {
    localStorage.setItem('purlay.projects.overview.view', JSON.stringify('items'));
    const at = await visit({
      path: `?project=${PROJECT_ID}`,
      over: { projectDashboard: () => new Promise(() => undefined) },
    });
    expect(
      within(at.main()).getByRole('tab', { name: 'Items' }).getAttribute('aria-selected'),
    ).toBe('false');
  });

  test('takes the quick filter off from its chip', async () => {
    const at = await visit({ path: '?view=items&only=overdue' });
    expect(at.asked[0]?.only).toBe('overdue');
    await person().click(within(at.main()).getByRole('button', { name: 'Remove: Overdue' }));
    await settle();
    expect(at.here()).toBe('/w/acme/projects?view=items');
  });
});

describe('a row', () => {
  test('says every fact it has, an item in no project among them, and opens from the keyboard', async () => {
    const at = await visit({
      pages: () =>
        pageOf([
          record(1, {
            assigneeId: IDS.alice,
            dueOn: '2020-01-02',
            priority: 'high',
            estimateMinutes: 90,
          }),
          record(2, { projectId: null }),
        ]),
      over: { workItems: () => Promise.resolve({ data: [], nextCursor: null }) },
    });
    const rows = [...at.main().querySelectorAll<HTMLElement>('[data-item-row]')];
    expect(rows[0]?.textContent).toContain('High');
    expect(rows[0]?.textContent).toContain('1h 30m');
    expect(within(must(rows[0])).getAllByRole('img', { name: 'Overdue' })).not.toHaveLength(0);
    expect(rows[1]?.textContent).toContain('No project');
    fireEvent.keyDown(must(rows[1]), { key: 'F2' });
    await settle();
    expect(at.here()).toContain(`item=${id(2)}`);
    await waitFor(() => {
      expect(at.view.container.ownerDocument.querySelector('[data-item-panel]')).not.toBeNull();
    });
  });
});

describe('the views menu', () => {
  test('shows another view, orders the list, and moves a view down', async () => {
    const moved: unknown[] = [];
    const views = [view(1), view(2)];
    const at = await visit({
      views,
      over: {
        reorderWorkspaceViews: (_workspace, request) => {
          moved.push(request);
          return Promise.resolve({ views });
        },
      },
    });
    let menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Görünüm 1' }));
    await settle();
    expect(at.here()).toContain(`itemview=${view(1).id}`);
    menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'By due date' }));
    await settle();
    expect(at.here()).toContain('sort=due');
    menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: /^Move down/ }));
    await settle();
    expect(moved).toHaveLength(1);
  });

  test('saves a shared view with Enter, and Cancel closes the dialog with nothing sent', async () => {
    const sent: unknown[] = [];
    const at = await visit({
      over: {
        createWorkspaceView: (_workspace, request) => {
          sent.push(request);
          return Promise.resolve(view(3, { ...request, createdBy: IDS.me }));
        },
      },
    });
    let menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: /^Save as a new view/ }));
    await settle();
    await person().click(at.view.getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(sent).toEqual([]);
    menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: /^Save as a new view/ }));
    await settle();
    await person().click(at.view.getByRole('checkbox'));
    await person().type(at.view.getByRole('textbox', { name: 'Name' }), 'Ortak{Enter}');
    await settle();
    expect(sent).toMatchObject([{ name: 'Ortak', visibility: 'shared' }]);
  });
});

describe('beyond the chips', () => {
  test('counts on a further chip what no chip names, and says a fact is held by “or” sets', async () => {
    const held = view(1, {
      definition: {
        v: 1,
        filter: { makers: [IDS.alice], any: [{ priorities: ['urgent'] }, { priorities: ['low'] }] },
        sort: 'due',
      },
    });
    const at = await visit({ path: `?view=items&itemview=${held.id}`, views: [held] });
    const further = within(at.main()).getByRole('button', { name: /^Other conditions 3/ });
    await person().click(further);
    await settle();
    expect(further.getAttribute('aria-expanded')).toBe('true');
    await person().keyboard('{Escape}');
    await settle();
    await person().click(within(at.main()).getByRole('button', { name: /^Priority/ }));
    await settle();
    expect(
      within(at.main())
        .getByRole('button', { name: /^Priority/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  test('moves a view up, and the panel steps through the list’s own order', async () => {
    const moved: { readonly ids: readonly string[] }[] = [];
    const views = [view(1), view(2)];
    const at = await visit({
      path: `?view=items&itemview=${view(2).id}`,
      views,
      over: {
        reorderWorkspaceViews: (_workspace, request) => {
          moved.push(request);
          return Promise.resolve({ views });
        },
      },
    });
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: /^Move up/ }));
    await settle();
    expect(moved[0]?.ids).toEqual([view(2).id, view(1).id]);
    fireEvent.click(must(at.main().querySelector<HTMLElement>(`[data-item="${id(1)}"]`)));
    await waitFor(() => {
      expect(at.view.container.ownerDocument.querySelector('[data-item-panel]')).not.toBeNull();
    });
    await settle();
    await person().keyboard('j');
    await settle();
    expect(at.here()).toContain(`item=${id(2)}`);
    // Closed, the panel gives the focus to the row it now shows, not the one it opened from.
    const panel = must(
      at.view.container.ownerDocument.querySelector<HTMLElement>('[data-item-panel]'),
    );
    await person().click(within(panel).getByRole('button', { name: 'Close' }));
    fireEvent.animationEnd(panel);
    await waitFor(() => {
      expectFocusOn(must(at.main().querySelector<HTMLElement>(`[data-item="${id(2)}"]`)));
    });
  });
});

describe('what a review found', () => {
  test('leaves no change in the address once it is saved into the view', async () => {
    let held = view(1, { createdBy: IDS.me });
    const at = await visit({
      path: `?view=items&itemview=${held.id}&priority=high`,
      over: {
        workspaceViews: () => Promise.resolve({ views: [held] }),
        updateWorkspaceView: (_workspace, _id, request) => {
          held = { ...held, definition: request.definition ?? held.definition };
          return Promise.resolve(held);
        },
      },
    });
    const menu = await openViews(at);
    await person().click(within(menu).getByRole('menuitem', { name: 'Save changes' }));
    await settle();
    await settle();
    expect(at.here()).toBe(`/w/acme/projects?view=items&itemview=${held.id}`);
  });

  test('waits for a read on its way before the further page, and asks it after', async () => {
    inView.restore();
    inView = installInView(() => false);
    let hold: Promise<void> | null = null;
    let arrive: () => void = () => undefined;
    const at = await visit({
      pages: async (asked) => {
        if (asked.after !== undefined) return pageOf([record(2)]);
        await hold;
        return pageOf([record(1)], 'next');
      },
    });
    hold = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await act(async () => {
      const workspaceId = aSession().memberships[0]?.workspace.id ?? '';
      projectChanged(at.view.world.client, workspaceId, PROJECT_ID, 'values');
      await Promise.resolve();
    });
    await settle();
    const line = (): Element => must(at.main().querySelector('[data-more] [role="gridcell"]'));
    await inView.bring(line());
    expect(at.asked.filter((each) => each.after !== undefined)).toHaveLength(0);
    // Still in reach as the read ends: asked then.
    inView.restore();
    inView = installInView();
    await act(async () => {
      arrive();
      await Promise.resolve();
    });
    await settle();
    await settle();
    expect(at.titles()).toEqual(['Madde 1', 'Madde 2']);
  });

  test('keeps the open item’s panel as a later read of it fails in passing', async () => {
    let fails = false;
    const at = await visit({
      path: `?view=items&item=${id(2)}`,
      pages: () => pageOf([record(1)]),
      over: {
        workItem: () =>
          fails ? Promise.reject(new ApiError(500, 'INTERNAL', 'No.')) : Promise.resolve(record(2)),
      },
    });
    fails = true;
    await act(async () => {
      const workspaceId = aSession().memberships[0]?.workspace.id ?? '';
      await at.view.world.client.refetchQueries({ queryKey: keys.workItem(workspaceId, id(2)) });
    });
    await settle();
    expect(at.here()).toContain(`item=${id(2)}`);
  });

  test('counts no item of no project into the projects’ number', async () => {
    const at = await visit({
      pages: () => pageOf([record(1), record(2, { projectId: null })]),
      over: { workItems: () => Promise.resolve({ data: [], nextCursor: null }) },
    });
    expect(lede(at)).toBe('2 items, by due date');
  });
});

describe("the Overview's tabs", () => {
  test('go round all three by the arrows, and leave the list’s parameters behind', async () => {
    const at = await visit({
      path: '?view=items&priority=high&sort=created',
      over: { projectDashboard: () => new Promise(() => undefined) },
    });
    const tab = within(at.main()).getByRole('tab', { name: 'Items' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab, { key: 'ArrowLeft' });
    await settle();
    expect(at.here()).toContain('view=table');
    expect(at.here()).not.toContain('priority');
    expect(at.here()).not.toContain('sort');
  });
});
