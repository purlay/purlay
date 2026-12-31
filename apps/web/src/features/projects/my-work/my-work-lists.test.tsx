/**
 * The items a person made, and those they follow (D-532), beside the work assigned to them: each a link of its own, its open
 * items and its done ones; who has each; a page at a time; changed one by one or many together, in every list that holds them; a
 * guest, who reads; and the states: loading, failed, empty.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  ChangedWorkItem,
  MeResponse,
  MyWorkItemsQuery,
  UpdateWorkItemRequest,
  WorkItem,
  WorkItemPage,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS, WHEN, aSession, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Announcer } from '../../../ui/announcer';
import { paletteGroups, publishedNow } from '../palette-actions';
import { LONG_PRESS_MS } from '../../../ui/long-press';
import { holdRow } from '../testing/hold-row';
import { broughtBack } from '../taken-away';
import { manyChangesServer } from '../testing/many-server';
import {
  DONE,
  MEMBERS,
  PROJECT,
  PROJECT_ID,
  ROW,
  TODO,
  clearToasts,
  id,
  must,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  // The items here keep one time through every test, so what one test took away would be known as gone to the next.
  broughtBack();
});

const record = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  id: id(n),
  title: `Item ${String(n)}`,
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  priority: 'none',
  assigneeId: IDS.alice,
  createdBy: IDS.me,
  createdAt: WHEN,
  updatedAt: WHEN,
  updatedBy: null,
  projectId: PROJECT_ID,
  typeId: null,
  statusId: TODO,
  parentId: null,
  number: n,
  depth: 1,
  rank: 'V',
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  commentCount: 0,
  ...over,
});

const ITEMS: readonly WorkItem[] = [
  record(5, { title: 'Iğdır şubesini aç' }),
  record(4, {
    title: 'Çay ısmarla',
    projectId: null,
    statusId: null,
    number: null,
    assigneeId: null,
  }),
  record(3, { title: 'Eski üyenin işi', assigneeId: id(991) }),
  record(2, { title: 'Biten iş', state: 'done', statusId: DONE }),
];

/** Runs `body` on a phone's width: every width query of the page matches (`usePhone`). */
const onPhone = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query.startsWith('(width <'),
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList,
  });
  try {
    await body();
  } finally {
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

type View = Awaited<ReturnType<typeof renderApp>>;

interface Visited {
  readonly view: View;
  readonly asked: MyWorkItemsQuery[];
  readonly updated: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
  /** Somebody else's change, told as a frame tells it: every read of the workspace's items is asked again. */
  readonly elsewhere: (
    change: (items: readonly WorkItem[]) => readonly WorkItem[],
  ) => Promise<void>;
}

const visit = async ({
  search = '?list=made',
  items = ITEMS,
  guest = false,
  pageSize = 50,
  over = {},
  locale,
}: {
  readonly search?: string;
  readonly items?: readonly WorkItem[];
  readonly guest?: boolean;
  readonly pageSize?: number;
  readonly over?: Partial<Api>;
  readonly locale?: 'tr';
} = {}): Promise<Visited> => {
  await clearToasts();
  const asked: MyWorkItemsQuery[] = [];
  const updated: Visited['updated'] = [];
  let world = [...items];
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: 'member',
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  const updateWorkItem: Api['updateWorkItem'] = (_workspace, itemId, request) => {
    updated.push({ itemId, request });
    const was = must(world.find((each) => each.id === itemId));
    const status = PROJECT.statuses.find((each) => each.id === request.status);
    const now: WorkItem = {
      ...was,
      ...(status === undefined ? {} : { statusId: status.id, state: status.category }),
      ...(request.state === undefined ? {} : { state: request.state }),
      ...(request.dueOn === undefined ? {} : { dueOn: request.dueOn }),
      updatedAt: '2026-12-09T10:00:00.000Z',
    };
    world = world.map((each) => (each.id === itemId ? now : each));
    return Promise.resolve({ ...now, previousUpdatedBy: null } satisfies ChangedWorkItem);
  };
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    {
      path: `/w/acme/projects/mine${search}`,
      ...(locale === undefined ? {} : { locale }),
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        members: () => Promise.resolve([...MEMBERS]),
        project: () => Promise.resolve(PROJECT),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () =>
          Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: world.length }),
        myWork: (_workspace, query) =>
          Promise.resolve({
            data: world.filter(
              (each) => each.assigneeId === IDS.me && (query.state ?? each.state) === each.state,
            ),
            nextCursor: null,
            placements: {},
            blocked: {},
          }),
        myWorkItems: (_workspace, query) => {
          asked.push(query);
          const shown = world.filter((each) => each.state === query.state);
          const from =
            query.before === undefined
              ? 0
              : shown.findIndex((each) => each.id === query.before) + 1;
          const data = shown.slice(from, from + pageSize);
          const page: WorkItemPage = {
            data,
            nextCursor: from + pageSize < shown.length ? must(data.at(-1)).id : null,
            blocked: data.some((each) => each.id === id(5))
              ? { [id(5)]: { count: 1, first: { id: id(8), key: 'IZM-8', title: 'Kira' } } }
              : {},
          };
          return Promise.resolve(page);
        },
        updateWorkItem,
        changeWorkItems: manyChangesServer({
          rowOf: (itemId) => world.find((each) => each.id === itemId),
          update: (itemId, request) => updateWorkItem(IDS.workspace, itemId, request),
          keep: () => {
            const was = world;
            return (): void => {
              world = was;
            };
          },
          onRequest: () => undefined,
        }),
        ...over,
      }),
    },
  );
  await settle();
  await waitFor(() => {
    if (view.getByRole('main').querySelector('nav') === null)
      throw new Error('My work has not drawn yet');
  });
  await settle();
  return {
    view,
    asked,
    updated,
    elsewhere: async (change): Promise<void> => {
      world = [...change(world)];
      await act(async () => {
        await view.world.client.invalidateQueries({ queryKey: keys.workItems(IDS.workspace) });
      });
      await settle();
    },
  };
};

const rows = (view: View): readonly string[] =>
  [...view.getByRole('main').querySelectorAll<HTMLElement>('[data-item-row]')].map((row) => {
    const itemId = row.getAttribute('data-item');
    return ITEMS.find((item) => item.id === itemId)?.title ?? String(itemId);
  });

const rowOf = (view: View, title: string): HTMLElement =>
  must(view.getByText(title).closest<HTMLElement>('[data-item-row]'));

const lists = (view: View): HTMLElement =>
  view.getByRole('navigation', { name: /Lists in My work|İşlerim listeleri/ });

describe('My work’s lists', () => {
  test('stand beside the assigned work as links, each its own address, and Back returns', async () => {
    const { view, asked } = await visit({ search: '' });
    const tabs = within(lists(view)).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Assigned', 'Made by me', 'Following']);
    expect(tabs.map((tab) => tab.getAttribute('href'))).toEqual([
      '/w/acme/projects/mine',
      '/w/acme/projects/mine?list=made',
      '/w/acme/projects/mine?list=following',
    ]);
    expect(asked).toEqual([]);
    const made = must(tabs[1]);
    await person().click(made);
    await settle();
    // The tabs are not drawn anew with the list, so the focus stays on the one pressed.
    expectFocusOn(made);
    expect(made.getAttribute('aria-current')).toBe('page');
    expect(asked).toEqual([{ list: 'made', state: 'open', limit: 50 }]);
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi']);
    act(() => {
      view.world.history.back();
    });
    await settle();
    expect(must(within(lists(view)).getAllByRole('link')[0]).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(rows(view)).toEqual([]);
  });

  test('a row says who has the item, its project and why it is blocked, and offers no section to move it to', async () => {
    const { view } = await visit();
    const first = rowOf(view, 'Iğdır şubesini aç');
    expect(within(first).getAllByRole('img', { name: 'Ayşe Yılmaz' })[0]).toBeDefined();
    expect(within(first).getByText(PROJECT.name, { selector: '[title]' })).toBeDefined();
    expect(first.textContent).toContain('IZM-8');
    expect(
      within(rowOf(view, 'Eski üyenin işi')).getByRole('img', { name: 'A former member' }),
    ).toBeDefined();
    expect(rowOf(view, 'Çay ısmarla').textContent).toContain('No project');
    expect(view.queryByRole('button', { name: 'Move to' })).toBeNull();
    first.focus();
    fireEvent.keyDown(first, { key: 'm' });
    await settle();
    expect(view.queryByRole('menu')).toBeNull();
    const [group] = paletteGroups(publishedNow(), { query: '', from: first });
    expect(must(group).actions.map((action) => action.id)).not.toContain('move-to-section');
    await expectNoAxeViolations(view.container);
  });

  test('its open items and its done ones, the done read alone', async () => {
    const { view, asked } = await visit({ search: '?list=following' });
    const which = view.getByRole('group', { name: 'Open or done items' });
    await person().click(within(which).getByRole('button', { name: 'Done' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain('list=following&state=done');
    expect(asked.at(-1)).toEqual({ list: 'following', state: 'done', limit: 50 });
    expect(rows(view)).toEqual(['Biten iş']);
    const done = rowOf(view, 'Biten iş');
    expect(within(done).queryByRole('checkbox')).toBeNull();
    expect(within(done).queryByRole('button', { name: 'Mark done' })).toBeNull();
    expect(within(done).getByRole('button', { name: 'Open item' })).toBeDefined();
    const [group] = paletteGroups(publishedNow(), { query: '', from: done });
    const offered = must(group).actions.map((action) => action.id);
    expect(offered).toContain('open');
    for (const none of ['mark-done', 'remind']) expect(offered).not.toContain(none);
  });

  test('reads a page at a time, and the last page gives the focus to what it brought', async () => {
    const { view, asked } = await visit({ pageSize: 2 });
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla']);
    const more = view.getByRole('button', { name: 'Load more' });
    more.focus();
    await person().click(more);
    await settle();
    expect(asked.at(-1)).toEqual({ list: 'made', state: 'open', limit: 50, before: id(4) });
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi']);
    expect(view.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(view.getByText('3 items are shown now')).toBeDefined();
    expectFocusOn(rowOf(view, 'Eski üyenin işi'));
  });

  test('a page that could not be read is said, the rows stay, and it is asked for again', async () => {
    let fail = true;
    const { view } = await visit({
      over: {
        myWorkItems: (_workspace, query) => {
          if (query.before === undefined)
            return Promise.resolve({ data: ITEMS.slice(0, 1), nextCursor: id(5), blocked: {} });
          if (fail) return Promise.reject(new ApiError(500, 'INTERNAL', 'down'));
          return Promise.resolve({ data: ITEMS.slice(1, 2), nextCursor: null, blocked: {} });
        },
      },
    });
    await person().click(view.getByRole('button', { name: 'Load more' }));
    await settle();
    expect(within(view.getByRole('main')).getByRole('alert').textContent).toContain(
      'The rest could not be loaded.',
    );
    expect(rows(view)).toEqual(['Iğdır şubesini aç']);
    fail = false;
    await person().click(view.getByRole('button', { name: 'Load more' }));
    await settle();
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla']);
  });

  test('Mark done takes a row off the open items, with Undo; the bar marks many done at once', async () => {
    const { view, updated } = await visit();
    fireEvent.click(
      within(rowOf(view, 'Iğdır şubesini aç')).getByRole('button', { name: 'Mark done' }),
    );
    await settle();
    expect(updated).toEqual([
      { itemId: id(5), request: { status: DONE, expectedUpdatedAt: WHEN } },
    ]);
    expect(rows(view)).toEqual(['Çay ısmarla', 'Eski üyenin işi']);
    fireEvent.click(view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi']);
    await clearToasts();
    fireEvent.click(view.getByRole('checkbox', { name: 'Select every item shown' }));
    await settle();
    const bar = must(document.querySelector<HTMLElement>('[data-selection-bar]'));
    expect(within(bar).queryByRole('button', { name: /Move to/ })).toBeNull();
    fireEvent.click(within(bar).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(rows(view)).toEqual([]);
    expect(view.getByText('No open items made by you')).toBeDefined();
  });

  describe('Cmd+Z takes back in every list the item stands in (D-530, D-532)', () => {
    // The person's own item, made and followed: it stands in all three.
    const own = ITEMS.map((item) => (item.id === id(5) ? { ...item, assigneeId: IDS.me } : item));
    const undo = async (): Promise<void> => {
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
      await settle();
    };
    const go = async (view: View, name: string): Promise<void> => {
      await person().click(
        within(view.getByRole('navigation', { name: 'Lists in My work' })).getByRole('link', {
          name,
        }),
      );
      await settle();
    };
    const tomorrow = async (within_: HTMLElement, view: View): Promise<void> => {
      fireEvent.click(within(within_).getByRole('button', { name: 'Due date' }));
      await settle();
      fireEvent.click(
        within(await view.findByRole('dialog', { name: 'Due date' })).getByRole('button', {
          name: /Tomorrow/,
        }),
      );
      await settle();
    };
    const chooseAll = async (view: View): Promise<HTMLElement> => {
      fireEvent.click(view.getByRole('checkbox', { name: 'Select every item shown' }));
      await settle();
      return must(document.querySelector<HTMLElement>('[data-selection-bar]'));
    };
    const TITLES = ['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi'];

    test.each(['made', 'following'] as const)('Mark done, from %s', async (list) => {
      const { view, updated } = await visit({ search: `?list=${list}`, items: own });
      // Every list has been read, so what is drawn next in each was held from before the change.
      for (const name of ['Made by me', 'Assigned', 'Following']) await go(view, name);
      await go(view, list === 'made' ? 'Made by me' : 'Following');
      fireEvent.click(
        within(rowOf(view, 'Iğdır şubesini aç')).getByRole('button', { name: 'Mark done' }),
      );
      await settle();
      expect(rows(view)).toEqual(['Çay ısmarla', 'Eski üyenin işi']);
      await undo();
      expect(updated.map(({ request }) => request.status)).toEqual([DONE, TODO]);
      expect(rows(view)).toEqual(TITLES);
      for (const name of ['Made by me', 'Following']) {
        await go(view, name);
        expect(rows(view)).toEqual(TITLES);
      }
      await go(view, 'Assigned');
      expect(rows(view)).toEqual(['Iğdır şubesini aç']);
      // Taken back once: a second press sends nothing.
      await undo();
      expect(updated).toHaveLength(2);
    });

    test('a due date, which no toast says', async () => {
      const { view, updated } = await visit({ items: own });
      await tomorrow(rowOf(view, 'Iğdır şubesini aç'), view);
      const day = must(updated[0]).request.dueOn;
      expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(within(rowOf(view, 'Iğdır şubesini aç')).getAllByText('—')).toHaveLength(1);
      await undo();
      expect(updated.map(({ request }) => request.dueOn)).toEqual([day, null]);
      for (const name of ['Made by me', 'Following', 'Assigned']) {
        await go(view, name);
        expect(
          within(rowOf(view, 'Iğdır şubesini aç')).queryByText(/Tomorrow|Yesterday/),
        ).toBeNull();
        expect(within(rowOf(view, 'Iğdır şubesini aç')).getAllByText('—')).toHaveLength(2);
      }
    });

    test('the chosen rows marked done, all of them by one press', async () => {
      const { view } = await visit({ items: own });
      const bar = await chooseAll(view);
      fireEvent.click(within(bar).getByRole('button', { name: 'Mark done' }));
      await settle();
      expect(rows(view)).toEqual([]);
      await undo();
      expect(rows(view)).toEqual(TITLES);
      await go(view, 'Following');
      expect(rows(view)).toEqual(TITLES);
      await go(view, 'Assigned');
      expect(rows(view)).toEqual(['Iğdır şubesini aç']);
    });

    test('the chosen rows given a due date', async () => {
      const { view, updated } = await visit({ search: '?list=following', items: own });
      await tomorrow(await chooseAll(view), view);
      expect(updated).toHaveLength(3);
      expect(updated.every(({ request }) => typeof request.dueOn === 'string')).toBe(true);
      await undo();
      expect(updated.slice(3).map(({ itemId, request }) => [itemId, request.dueOn])).toEqual([
        [id(5), null],
        [id(4), null],
        [id(3), null],
      ]);
    });
  });

  test('a change is drawn before the server answers', async () => {
    const { view } = await visit({
      over: { updateWorkItem: () => new Promise(() => undefined) },
    });
    const first = rowOf(view, 'Iğdır şubesini aç');
    expect(within(first).queryByText('Done')).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(within(rowOf(view, 'Iğdır şubesini aç')).getByText('Done')).toBeDefined();
  });

  test('a change refused puts the row back as it was', async () => {
    const { view } = await visit({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(500, 'INTERNAL', 'down')),
      },
    });
    fireEvent.click(
      within(rowOf(view, 'Iğdır şubesini aç')).getByRole('button', { name: 'Mark done' }),
    );
    await settle();
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi']);
  });

  test('the keys of a row: Space chooses, Shift and an arrow grow it, Ctrl A takes all, Escape lets go, Enter opens', async () => {
    const { view } = await visit();
    const selected = (): readonly string[] =>
      [...view.getByRole('main').querySelectorAll('[data-item-row][aria-selected="true"]')].map(
        (row) => row.getAttribute('data-item') ?? '',
      );
    const first = rowOf(view, 'Iğdır şubesini aç');
    first.focus();
    fireEvent.keyDown(first, { key: ' ' });
    await settle();
    expect(selected()).toEqual([id(5)]);
    fireEvent.keyDown(first, { key: 'ArrowDown', shiftKey: true });
    await settle();
    expect(selected()).toEqual([id(5), id(4)]);
    expectFocusOn(rowOf(view, 'Çay ısmarla'));
    fireEvent.keyDown(rowOf(view, 'Çay ısmarla'), { key: 'a', ctrlKey: true });
    await settle();
    expect(selected()).toEqual([id(5), id(4), id(3)]);
    fireEvent.keyDown(rowOf(view, 'Çay ısmarla'), { key: 'Escape' });
    await settle();
    expect(selected()).toEqual([]);
    // Alt and an arrow is chat's next unread elsewhere: here it is the list's, and moves nothing.
    expect(fireEvent.keyDown(rowOf(view, 'Çay ısmarla'), { key: 'ArrowDown', altKey: true })).toBe(
      false,
    );
    fireEvent.keyDown(rowOf(view, 'Çay ısmarla'), { key: 'Enter' });
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(id(4));
  });

  test('Escape on a row’s box lets the chosen rows go, the focus back on its row', async () => {
    const { view } = await visit();
    const box = within(rowOf(view, 'Çay ısmarla')).getByRole('checkbox');
    fireEvent.click(box);
    await settle();
    fireEvent.keyDown(box, { key: 'Escape' });
    await settle();
    expect(view.queryByRole('toolbar', { name: 'Selected items' })).toBeNull();
    expectFocusOn(rowOf(view, 'Çay ısmarla'));
  });

  test('on a phone a held row is chosen without its sheet (D-415), and a guest holds nothing', async () => {
    await onPhone(async () => {
      const { view } = await visit();
      await holdRow(rowOf(view, 'Çay ısmarla'), LONG_PRESS_MS);
      expect(view.getByRole('toolbar', { name: 'Selected items' }).textContent).toContain(
        '1 selected',
      );
      expect(view.queryByRole('dialog')).toBeNull();
      view.unmount();
      const guest = await visit({ search: '?list=following', guest: true });
      await holdRow(rowOf(guest.view, 'Çay ısmarla'), LONG_PRESS_MS);
      expect(guest.view.queryByRole('toolbar', { name: 'Selected items' })).toBeNull();
    });
  });

  test('⌘K finds a row of the list by its key and offers what its menu does', async () => {
    await visit();
    const [group] = paletteGroups(publishedNow(), { query: 'IZM-5', from: null });
    expect(must(group).actions.map((action) => action.id)).toContain('open');
  });

  test('a phone’s sheet closes with Escape, and the list is as it was', async () => {
    await onPhone(async () => {
      const { view } = await visit();
      fireEvent.click(
        within(rowOf(view, 'Iğdır şubesini aç')).getByRole('button', { name: /^More for/ }),
      );
      await settle();
      fireEvent.keyDown(view.getByRole('dialog'), { key: 'Escape' });
      await waitFor(() => {
        expect(view.queryByRole('dialog')).toBeNull();
      });
    });
  });

  test('Shift with a box chooses every row from the last one chosen to it', async () => {
    const { view } = await visit();
    fireEvent.click(within(rowOf(view, 'Iğdır şubesini aç')).getByRole('checkbox'));
    await settle();
    fireEvent.click(within(rowOf(view, 'Eski üyenin işi')).getByRole('checkbox'), {
      shiftKey: true,
    });
    await settle();
    const bar = view.getByRole('toolbar', { name: 'Selected items' });
    expect(within(bar).getByRole('status').textContent).toBe('3 selected');
  });

  test('Clear gives the focus to the first row when it was on no chosen one', async () => {
    const { view } = await visit();
    fireEvent.click(within(rowOf(view, 'Çay ısmarla')).getByRole('checkbox'));
    await settle();
    const bar = view.getByRole('toolbar', { name: 'Selected items' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Clear selection' }));
    await settle();
    expectFocusOn(rowOf(view, 'Iğdır şubesini aç'));
  });

  test('a row’s menu, by the menu key and a right click, says what it does and nothing of sections', async () => {
    const { view } = await visit();
    const first = rowOf(view, 'Iğdır şubesini aç');
    first.focus();
    fireEvent.keyDown(first, { key: 'F10', shiftKey: true });
    await settle();
    const menu = view.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Mark done/ })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: /Remind me/ })).toBeDefined();
    expect(within(menu).queryByRole('menuitem', { name: /Move to/ })).toBeNull();
    fireEvent.keyDown(menu, { key: 'Escape' });
    await settle();
    // An item in no project has no key: its menu copies its title and link, and is named by the title.
    fireEvent.contextMenu(rowOf(view, 'Çay ısmarla'));
    await settle();
    expect(view.getByRole('menu', { name: 'More for “Çay ısmarla”' })).toBeDefined();
  });

  test('on a phone a press opens the row’s sheet, which moves it to no section, and with rows chosen takes one more', async () => {
    await onPhone(async () => {
      const { view, updated } = await visit();
      const main = view.getByRole('main');
      expect(within(main).getByRole('button', { name: 'Reminders' })).toBeDefined();
      fireEvent.click(rowOf(view, 'Iğdır şubesini aç'));
      await settle();
      const sheet = view.getByRole('dialog');
      expect(
        within(sheet)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Mark done', 'Due date', 'Remind me…', 'Open item', 'Select']);
      fireEvent.click(within(sheet).getByRole('button', { name: 'Select' }));
      await settle();
      fireEvent.click(rowOf(view, 'Eski üyenin işi'));
      await settle();
      expect(main.querySelectorAll('[aria-selected="true"]')).toHaveLength(2);
      expect(view.queryByRole('dialog')).toBeNull();
      fireEvent.keyDown(rowOf(view, 'Eski üyenin işi'), { key: 'Escape' });
      await settle();
      fireEvent.click(rowOf(view, 'Iğdır şubesini aç'));
      await settle();
      fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name: 'Due date' }));
      fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name: 'No date' }));
      await settle();
      // It had none: nothing is sent.
      expect(updated).toEqual([]);
      fireEvent.click(rowOf(view, 'Iğdır şubesini aç'));
      await settle();
      fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name: 'Due date' }));
      fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name: /^Tomorrow/ }));
      await settle();
      expect(updated.map((each) => each.itemId)).toEqual([id(5)]);
    });
  });

  test('the row’s sheet opens the item, marks it done and sets a reminder', async () => {
    await onPhone(async () => {
      const { view, updated } = await visit();
      const act = async (title: string, name: string): Promise<void> => {
        fireEvent.click(
          within(rowOf(view, title)).getByRole('button', { name: new RegExp('^More for') }),
        );
        await settle();
        fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name }));
        await settle();
      };
      await act('Çay ısmarla', 'Mark done');
      expect(updated.map((each) => each.itemId)).toEqual([id(4)]);
      expect(rows(view)).not.toContain('Çay ısmarla');
      await act('Eski üyenin işi', 'Remind me…');
      expect(within(view.getByRole('dialog')).getAllByText(/Remind/).length).toBeGreaterThan(0);
      fireEvent.keyDown(must(document.activeElement), { key: 'Escape' });
      await settle();
      await act('Iğdır şubesini aç', 'Open item');
      expect(view.world.history.stack.at(-1)).toContain(id(5));
    });
  });

  test('the sheet of a done item only opens it; so does a guest’s, beside a reminder', async () => {
    await onPhone(async () => {
      const buttonsOf = async (visited: Visited, title: string): Promise<readonly string[]> => {
        fireEvent.click(rowOf(visited.view, title));
        await settle();
        return within(visited.view.getByRole('dialog'))
          .getAllByRole('button')
          .map((button) => button.textContent);
      };
      const done = await visit({ search: '?list=made&state=done' });
      expect(await buttonsOf(done, 'Biten iş')).toEqual(['Open item']);
      done.view.unmount();
      const guest = await visit({ search: '?list=following', guest: true });
      expect(await buttonsOf(guest, 'Iğdır şubesini aç')).toEqual(['Remind me…', 'Open item']);
    });
  });

  test('who has an item is a dash’s place kept until the people are read, not a former member', async () => {
    const { view } = await visit({ over: { members: () => new Promise(() => undefined) } });
    const row = rowOf(view, 'Eski üyenin işi');
    expect(within(row).queryByRole('img', { name: 'A former member' })).toBeNull();
  });

  test('the bar gives its focus back: closed, to the row it was on; its rows gone, to the row in their place', async () => {
    const { view } = await visit();
    const bar = (): HTMLElement =>
      must(document.querySelector<HTMLElement>('[data-selection-bar]'));
    const choose = async (title: string): Promise<void> => {
      const row = rowOf(view, title);
      row.focus();
      fireEvent.click(within(row).getByRole('checkbox'));
      await settle();
    };
    await choose('Çay ısmarla');
    const clear = within(bar()).getByRole('button', { name: 'Clear selection' });
    clear.focus();
    fireEvent.click(clear);
    await settle();
    expectFocusOn(rowOf(view, 'Çay ısmarla'));
    await choose('Çay ısmarla');
    const done = within(bar()).getByRole('button', { name: 'Mark done' });
    done.focus();
    fireEvent.click(done);
    await settle();
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Eski üyenin işi']);
    expectFocusOn(rowOf(view, 'Eski üyenin işi'));
  });

  test('a right click opens the row’s menu', async () => {
    const { view } = await visit();
    fireEvent.contextMenu(rowOf(view, 'Eski üyenin işi'));
    await settle();
    expect(view.getByRole('menu', { name: 'More for IZM-3' })).toBeDefined();
  });

  test('what somebody else changes is drawn: an item gone from the person’s sight leaves, a new one stands first', async () => {
    const { view, elsewhere } = await visit({ search: '?list=following' });
    await elsewhere((items) => items.filter((item) => item.id !== id(5)));
    expect(rows(view)).toEqual(['Çay ısmarla', 'Eski üyenin işi']);
    await elsewhere(() => []);
    expect(rows(view)).toEqual([]);
    expect(view.getByText('You follow no open items')).toBeDefined();
  });

  test('the row in focus, gone by somebody else’s act, is said by its key, the focus on the next (#1861)', async () => {
    const { view, elsewhere } = await visit({ search: '?list=following' });
    act(() => {
      rowOf(view, 'Eski üyenin işi').focus();
    });
    await elsewhere((items) => items.filter((item) => item.id !== id(3)));
    expect(
      view.getByRole('main').textContent.split('IZM-3 is no longer in this list'),
    ).toHaveLength(2);
    expect(document.activeElement?.closest('[data-item-row]') === null).toBe(false);
    view.unmount();
  });

  test('the last row of a list, in focus, gone by somebody else’s act: said once, the focus on the heading (#2992)', async () => {
    const { view, elsewhere } = await visit({ search: '?list=following' });
    await elsewhere((items) => items.filter((item) => item.id === id(3)));
    act(() => {
      rowOf(view, 'Eski üyenin işi').focus();
    });
    await elsewhere(() => []);
    expect(view.getByText('You follow no open items')).toBeDefined();
    expectFocusOn(view.getByRole('heading', { level: 1 }));
    await settle();
    const said = [...document.querySelectorAll('[role="status"], [aria-live="polite"]')].map(
      (line) => line.textContent,
    );
    expect(said.join(' | ').split('IZM-3 is no longer in this list')).toHaveLength(2);
    view.unmount();
  });

  test('a guest has what they follow, and reads it: no list of items made, no box, nothing to change', async () => {
    const { view, asked } = await visit({ search: '?list=following', guest: true });
    expect(
      within(lists(view))
        .getAllByRole('link')
        .map((tab) => tab.textContent),
    ).toEqual(['Assigned', 'Following']);
    expect(rows(view)).toEqual(['Iğdır şubesini aç', 'Çay ısmarla', 'Eski üyenin işi']);
    expect(view.getByText('You can read these items. Project members change them.')).toBeDefined();
    expect(view.queryByRole('checkbox')).toBeNull();
    for (const name of ['Mark done', 'Due date', 'New item'])
      expect(view.queryByRole('button', { name })).toBeNull();
    const first = rowOf(view, 'Iğdır şubesini aç');
    first.focus();
    fireEvent.keyDown(first, { key: ' ' });
    await settle();
    expect(document.querySelector('[data-selection-bar]')).toBeNull();
    expect(asked.map((query) => query.list)).toEqual(['following']);
  });

  test('a link to the items made is a guest’s assigned work', async () => {
    const { view, asked } = await visit({ guest: true });
    expect(asked).toEqual([]);
    expect(view.getByText('Nothing is assigned to you')).toBeDefined();
  });

  test.each([
    ['?list=made', 'No open items made by you'],
    ['?list=made&state=done', 'None of the items you made is done yet'],
    ['?list=following', 'You follow no open items'],
    ['?list=following&state=done', 'None of the items you follow is done yet'],
  ])('%s with nothing in it says so', async (search, title) => {
    const { view } = await visit({ search, items: [] });
    expect(view.getByRole('heading', { name: title })).toBeDefined();
    expect(within(view.getByRole('main')).getByRole('button', { name: 'New item' })).toBeDefined();
    await expectNoAxeViolations(view.container);
  });

  test('a list that could not be read is said, with Retry; so is a project its rows name', async () => {
    let fail = true;
    const boom = (): Promise<never> => Promise.reject(new ApiError(500, 'INTERNAL', 'down'));
    const page = { data: ITEMS.slice(0, 1), nextCursor: null, blocked: {} };
    const { view } = await visit({
      over: {
        myWorkItems: () => (fail ? boom() : Promise.resolve(page)),
        project: () => (fail ? boom() : Promise.resolve(PROJECT)),
      },
    });
    expect(view.getByRole('heading', { name: 'The items couldn’t load' })).toBeDefined();
    fail = false;
    await person().click(within(view.getByRole('main')).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(rows(view)).toEqual(['Iğdır şubesini aç']);
    view.unmount();
    let unread = true;
    const { view: second } = await visit({
      over: {
        myWorkItems: () => Promise.resolve(page),
        project: () => (unread ? boom() : Promise.resolve(PROJECT)),
      },
    });
    expect(second.getByRole('heading', { name: 'The items couldn’t load' })).toBeDefined();
    expect(rows(second)).toEqual([]);
    unread = false;
    await person().click(within(second.getByRole('main')).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(rows(second)).toEqual(['Iğdır şubesini aç']);
  });

  test('in Turkish', async () => {
    const { view } = await visit({ search: '?list=following', locale: 'tr' });
    expect(
      within(lists(view))
        .getAllByRole('link')
        .map((tab) => tab.textContent),
    ).toEqual(['Atananlar', 'Açtıklarım', 'Takip ettiklerim']);
    expect(view.getByRole('button', { name: 'Biten' })).toBeDefined();
    expect(view.getByRole('grid', { name: 'Takip ettiklerim' })).toBeDefined();
  });
});
