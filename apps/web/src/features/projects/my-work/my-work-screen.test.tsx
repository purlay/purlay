/**
 * My work as the person meets it (plan G4, D-386, design spec v1): their open work in To plan, Do today, Do next week and Do
 * later, with Overdue and Today by the workspace's day; moved by M's menu, Alt+arrow, a drag and the phone's sheet, each sent
 * as the placement the server takes, with Undo; Mark done, the due date and a section's add line; a guest who places but
 * changes nothing; and the states: loading, failed, first use, all done, the ceiling.
 */
import { cssVar } from '@purlay/tokens';
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import {
  addDays,
  dayInZone,
  type ChangedWorkItem,
  type CreateWorkItemRequest,
  type MeResponse,
  type BlockedBy,
  type MyWorkPage,
  type MyWorkPlacement,
  type PlaceMyWorkBulkRequest,
  type PlaceMyWorkRequest,
  type UpdateWorkItemRequest,
  type WorkItem,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { typeDay } from '../../../testing/date';
import { installDom } from '../../../testing/dom';
import { holdMenuFade } from '../../../testing/menu-fade';
import { holdDay } from '../../../testing/hold-day';
import { IDS, WHEN, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { memoryStorage } from '../../../testing/fakes';
import { person } from '../../../testing/user';
import { Announcer } from '../../../ui/announcer';
import { spokenWords } from '../../../testing/spoken-words';
import type { ClientStorage } from '../../../data/browser-storage';
import { singleKeysKey } from '../../shortcuts/single-keys';
import {
  DONE,
  PROJECT,
  PROJECT_ID,
  ROW,
  TODO,
  clearToasts,
  id,
  must,
  settle,
  tallViewports,
  wholeLine,
} from '../testing/project-world';
import { barRoom } from '../testing/bar-room';
import { manyChangesServer } from '../testing/many-server';
import { applyMove, type MyWorkData } from './model';
import type { MyWorkRead } from './my-work-read';
import { paletteGroups, publishedNow, type ActionGroup } from '../palette-actions';
import { LONG_PRESS_MS } from '../../../ui/long-press';
import { holdRow } from '../testing/hold-row';
import { askedOf } from '../testing/asked-item';
import { openCopies } from '../testing/open-copies';
import { broughtBack } from '../taken-away';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  // The items here keep one time through every test, so what one test took away would be known as gone to the next.
  broughtBack();
});

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);

const record = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  id: id(n),
  title: `Item ${String(n)}`,
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  priority: 'none',
  assigneeId: IDS.me,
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

const placed = (section: MyWorkPlacement['section'], rank: string): MyWorkPlacement => ({
  section,
  rank,
  updatedAt: WHEN,
});

/** Overdue IZM-1 unplaced; IZM-2 (due today) and IZM-3 in Do today; an item in no project in Do later. */
const ITEMS: readonly WorkItem[] = [
  record(1, { title: 'Sözleşme taslağını hazırla', dueOn: addDays(TODAY, -2) }),
  record(2, { title: 'Write the release notes', dueOn: TODAY, priority: 'high' }),
  record(3, { title: 'Taşıma firmasına envanteri ilet', dueOn: addDays(TODAY, 3) }),
  record(4, { title: 'Kişisel not', projectId: null, statusId: null, number: null }),
];
const PLACEMENTS: Readonly<Record<string, MyWorkPlacement | null>> = {
  [id(1)]: null,
  [id(2)]: placed('today', 'V'),
  [id(3)]: placed('today', 'k'),
  [id(4)]: placed('later', 'V'),
};

interface Sent {
  readonly placed: { readonly itemId: string; readonly request: PlaceMyWorkRequest }[];
  readonly placedMany: PlaceMyWorkBulkRequest['placements'][];
  readonly unplaced: string[];
  readonly updated: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
  /** How many items each request of many asked for. */
  readonly manyRequests: number[];
  readonly created: CreateWorkItemRequest[];
  readonly asked: {
    readonly state?: string;
    readonly completed_from?: string;
    readonly after?: string;
    readonly limit?: number;
  }[];
}

const visit = async ({
  items = ITEMS,
  placements = PLACEMENTS,
  guest = false,
  over = {},
  hadWork = false,
  blocked = {},
  locale,
  zone,
  storage,
}: {
  /** The page's storage, for what a person kept (single keys off, D-453). */
  readonly storage?: ClientStorage;
  readonly items?: readonly WorkItem[];
  readonly placements?: Readonly<Record<string, MyWorkPlacement | null>>;
  readonly guest?: boolean;
  readonly over?: Partial<Api>;
  readonly hadWork?: boolean;
  readonly blocked?: MyWorkPage['blocked'];
  readonly locale?: 'tr';
  /** The workspace's zone, as the server resolved it; UTC where none is given. */
  readonly zone?: string;
} = {}): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly sent: Sent;
  /** Someone else's change of the items: read again as the screen does when the window takes the focus back. */
  readonly elsewhere: (
    change: (items: readonly WorkItem[]) => readonly WorkItem[],
  ) => Promise<void>;
  /** From now on the list cannot be read. */
  readonly goOffline: () => void;
}> => {
  await clearToasts();
  const sent: Sent = {
    placed: [],
    placedMany: [],
    unplaced: [],
    updated: [],
    manyRequests: [],
    created: [],
    asked: [],
  };
  let isOffline = false;
  let world: MyWorkData = {
    items: [...items],
    placements: { ...placements },
    blocked: {},
    capped: false,
  };
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: 'member',
      ...(zone === undefined ? {} : { effectiveTimeZone: zone }),
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  const updateHere: Api['updateWorkItem'] = (_workspace, itemId, request) => {
    sent.updated.push({ itemId, request });
    const was = must(world.items.find((each) => each.id === itemId));
    const status = PROJECT.statuses.find((each) => each.id === request.status);
    const now: WorkItem = {
      ...was,
      ...(status === undefined ? {} : { statusId: status.id, state: status.category }),
      ...(request.state === undefined ? {} : { state: request.state }),
      ...(request.dueOn === undefined ? {} : { dueOn: request.dueOn }),
      updatedAt: '2026-12-09T10:00:00.000Z',
    };
    world = { ...world, items: world.items.map((each) => (each.id === itemId ? now : each)) };
    return Promise.resolve({ ...now, previousUpdatedBy: null } satisfies ChangedWorkItem);
  };
  // What a test says of one item's route holds for one of many, and such a test keeps no items of its own to look at.
  const updateWorkItem = over.updateWorkItem ?? updateHere;
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    {
      path: '/w/acme/projects/mine',
      ...(locale === undefined ? {} : { locale }),
      ...(storage === undefined ? {} : { storage }),
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        project: () => Promise.resolve(PROJECT),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () =>
          Promise.resolve({
            rows: [ROW],
            noProjectCount: 0,
            myOpenCount: world.items.filter((each) => each.state === 'open').length,
          }),
        myWork: (_workspace, query) => {
          sent.asked.push({ ...query });
          if (isOffline) return Promise.reject(new ApiError(0, 'NETWORK', 'offline'));
          const shown = world.items.filter(
            (each) => query.state === undefined || each.state === query.state,
          );
          const page: MyWorkPage = {
            data: query.limit === 1 ? (hadWork ? [record(9, { state: 'done' })] : []) : shown,
            nextCursor: null,
            placements: Object.fromEntries(
              shown.map((each) => [each.id, world.placements[each.id] ?? null]),
            ),
            blocked,
          };
          return Promise.resolve(page);
        },
        placeMyWorkItem: (_workspace, itemId, request) => {
          sent.placed.push({ itemId, request });
          world = applyMove(world, { kind: 'place', itemId, request });
          return Promise.resolve({ itemId, placement: world.placements[itemId] ?? null });
        },
        placeMyWorkItems: (_workspace, { placements }) => {
          sent.placedMany.push(placements);
          // In the order given, each last of its section or unplaced, as the server does.
          for (const each of placements)
            world = applyMove(
              world,
              each.section === null
                ? { kind: 'unplace', itemId: each.itemId }
                : { kind: 'place', itemId: each.itemId, request: { section: each.section } },
            );
          return Promise.resolve({
            placements: placements.map((each) => ({
              itemId: each.itemId,
              placement: world.placements[each.itemId] ?? null,
            })),
          });
        },
        unplaceMyWorkItem: (_workspace, itemId) => {
          sent.unplaced.push(itemId);
          world = applyMove(world, { kind: 'unplace', itemId });
          return Promise.resolve();
        },
        updateWorkItem,
        changeWorkItems: manyChangesServer({
          rowOf: (itemId) =>
            updateWorkItem === updateHere
              ? world.items.find((each) => each.id === itemId)
              : undefined,
          update: (itemId, request) => updateWorkItem(IDS.workspace, itemId, request),
          keep: () => {
            const was = world;
            return (): void => {
              world = was;
            };
          },
          onRequest: (count) => sent.manyRequests.push(count),
        }),
        createWorkItems: (_workspace, { items }) => {
          const made = items.map((asked, at) => {
            sent.created.push(askedOf(asked));
            return record(70 + at, {
              id: asked.id,
              title: asked.title,
              projectId: null,
              number: null,
            });
          });
          world = {
            ...world,
            items: [...world.items, ...made],
            placements: {
              ...world.placements,
              ...Object.fromEntries(made.map((each) => [each.id, null])),
            },
          };
          return Promise.resolve({ items: made });
        },
        createWorkItem: (_workspace, input) => {
          sent.created.push(askedOf(input));
          const made = record(50 + sent.created.length, {
            title: input.title,
            projectId: input.projectId ?? null,
            number: input.projectId === undefined ? null : 50 + sent.created.length,
          });
          world = {
            ...world,
            items: [...world.items, made],
            placements: { ...world.placements, [made.id]: null },
          };
          return Promise.resolve(made);
        },
        ...over,
      }),
    },
  );
  await settle();
  // The screen is a chunk of its own: on a cold run it may take longer than a few turns to arrive and read.
  await waitFor(() => {
    const here = view.getByRole('main');
    if (here.querySelector('h1') === null || here.textContent.includes('Loading your items'))
      throw new Error('My work has not drawn yet');
  });
  await settle();
  const elsewhere = async (
    change: (items: readonly WorkItem[]) => readonly WorkItem[],
  ): Promise<void> => {
    world = { ...world, items: [...change(world.items)] };
    window.dispatchEvent(new Event('focus'));
    await settle();
  };
  const goOffline = (): void => {
    isOffline = true;
  };
  return { view, sent, elsewhere, goOffline };
};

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

const main = (view: Awaited<ReturnType<typeof visit>>['view']): HTMLElement =>
  view.getByRole('main');
const rowOf = (view: Awaited<ReturnType<typeof visit>>['view'], title: string): HTMLElement =>
  must(
    [...main(view).querySelectorAll<HTMLElement>('[data-item-row]')].find((row) =>
      row.textContent.includes(title),
    ),
  );
const sectionTitles = (view: Awaited<ReturnType<typeof visit>>['view']): string[] =>
  [...main(view).querySelectorAll<HTMLElement>('[data-line="item"]')].map(
    (row) =>
      `${row.dataset['section'] ?? ''}:${row.querySelector('[title]')?.getAttribute('title') ?? ''}`,
  );

/**
 * Nothing is laid out here: each line is given a box by its place in the list, 48 tall, until `restore`. `lines` are the
 * list's lines in order.
 */
const layOut = (
  view: Awaited<ReturnType<typeof visit>>['view'],
): { readonly lines: () => HTMLElement[]; readonly restore: () => void } => {
  const real = must(Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect'));
  const lines = (): HTMLElement[] => [...main(view).querySelectorAll<HTMLElement>('[data-line]')];
  Element.prototype.getBoundingClientRect = function box(this: Element): DOMRect {
    const at = lines().indexOf(this as HTMLElement);
    const top = at === -1 ? 0 : at * 48;
    return {
      top,
      bottom: top + 48,
      left: 0,
      right: 800,
      width: 800,
      height: 48,
      x: 0,
      y: top,
      toJSON: () => ({}),
    };
  };
  return {
    lines,
    restore: (): void => {
      Object.defineProperty(Element.prototype, 'getBoundingClientRect', real);
    },
  };
};

describe('My work', () => {
  test('draws the sections in order with their counts, each row with its key, project, status and due badge', async () => {
    const { view } = await visit();
    const heads = [...main(view).querySelectorAll('[data-line="head"]')].map(
      (head) => head.querySelector('[data-group-pill]')?.textContent,
    );
    expect(heads).toEqual([
      'To plan1, 1 item',
      'Do today2, 2 items',
      'Do next week0, 0 items',
      'Do later1, 1 item',
    ]);
    expect(sectionTitles(view)).toEqual([
      'plan:Sözleşme taslağını hazırla',
      'today:Write the release notes',
      'today:Taşıma firmasına envanteri ilet',
      'later:Kişisel not',
    ]);
    const late = rowOf(view, 'Sözleşme');
    expect(late.textContent).toContain('IZM-1');
    expect(late.textContent).toContain('Overdue');
    expect(late.textContent).toContain(PROJECT.name);
    expect(late.textContent).toContain('To do');
    expect(rowOf(view, 'release notes').textContent).toContain('Today');
    expect(rowOf(view, 'Kişisel not').textContent).toContain('No project');
    expect(main(view).textContent).toContain('New assignments land here until you place them');
    expect(main(view).textContent).toContain('Nothing here. Drag an item in, or press M on a row');
    // The lede: open, overdue and due today, then the workspace's day.
    expect(main(view).textContent).toContain('4 open');
    expect(main(view).textContent).toContain('1 overdue');
    expect(main(view).textContent).toContain('1 due today');
    expect(main(view).textContent).toContain('Workspace day:');
    // Its place on the rail (D-437), its count said as what it counts.
    const place = await within(view.getByRole('navigation', { name: 'Places' })).findByRole(
      'link',
      { name: /^My work/ },
    );
    expect(place.textContent).toContain('My work');
    expect(place.textContent).toContain('4, 4 open items');
    // One view, List: nothing promises a Calendar that is not built (D-389), and one view is no tab list.
    expect(within(main(view)).queryByRole('tablist')).toBeNull();
    expect(main(view).textContent).not.toContain('Calendar');
    expect(main(view).textContent).not.toContain('Soon');
    await expectNoAxeViolations(main(view));
    view.unmount();
  });

  test('the title starts at the same place on a row with a key and one of no project: the key has its column either way', async () => {
    const { view } = await visit();
    const titleOf = (row: HTMLElement): HTMLElement =>
      must(row.querySelector<HTMLElement>('[title]'));
    const beforeTitle = (row: HTMLElement): HTMLElement =>
      must(titleOf(row).previousElementSibling as HTMLElement | null);
    // The key's column: a key sits in it, and a row with none keeps it empty, hidden from a screen reader. Both take the list's
    // one measured width over the List's floor (`e2e/projects-my-work.e2e.ts` measures it and where the titles start).
    const keyed = beforeTitle(rowOf(view, 'Sözleşme'));
    const keyless = beforeTitle(rowOf(view, 'Kişisel not'));
    expect(keyed.textContent).toBe('IZM-1');
    expect([...keyed.classList]).toContain('min-w-key');
    expect(keyed.style.width).not.toBe('');
    expect(keyless.textContent).toBe('');
    expect([...keyless.classList]).toContain('min-w-key');
    expect(keyless.style.width).toBe(keyed.style.width);
    expect(keyless.className).toContain('max-phone:hidden');
    expect(keyless.getAttribute('aria-hidden')).toBe('true');
    view.unmount();
  });

  test('gone elsewhere while Move to fades, the person keeps the focus: the row does not take it (#2624)', async () => {
    const fade = holdMenuFade();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    try {
      const { view } = await visit();
      const row = rowOf(view, 'Sözleşme');
      act(() => {
        row.focus();
      });
      fireEvent.keyDown(row, { key: 'm' });
      await settle();
      await view.findByRole('menu');
      await person().keyboard('{Escape}');
      act(() => {
        elsewhere.focus();
      });
      fade.end();
      await settle();
      expect(view.queryByRole('menu')).toBeNull();
      expectFocusOn(elsewhere);
      view.unmount();
    } finally {
      fade.release();
      elsewhere.remove();
    }
  });

  test('M opens Move to on the row, saying who sees it; a move is sent, said with Undo, and Undo puts it back', async () => {
    const { view, sent } = await visit();
    const row = rowOf(view, 'Sözleşme');
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: 'm' });
    await settle();
    const menu = await view.findByRole('menu');
    expect(menu.textContent).toContain('Only you see where your items sit');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Do later/ }));
    await settle();
    expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'later' } }]);
    expect(sectionTitles(view)).toContain('later:Sözleşme taslağını hazırla');
    const toast = await view.findByText('Moved IZM-1 to Do later');
    fireEvent.click(within(must(toast.closest('div'))).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.unplaced).toEqual([id(1)]);
    expect(sectionTitles(view)[0]).toBe('plan:Sözleşme taslağını hazırla');
    view.unmount();
  });

  test('with single keys off (D-453), M does nothing and no M is drawn', async () => {
    const storage = memoryStorage();
    storage.setItem(singleKeysKey(IDS.me), 'off');
    const { view } = await visit({ storage });
    expect(view.queryByText('M', { selector: 'kbd' })).toBeNull();
    const row = rowOf(view, 'Sözleşme');
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: 'm' });
    await settle();
    expect(view.queryByRole('menu')).toBeNull();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('Alt+arrows move one place and over a section edge; in To plan they are refused and say why', async () => {
    const { view, sent } = await visit();
    fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(sent.placed).toEqual([{ itemId: id(2), request: { section: 'today', after: id(3) } }]);
    expect(sectionTitles(view).filter((each) => each.startsWith('today'))).toEqual([
      'today:Taşıma firmasına envanteri ilet',
      'today:Write the release notes',
    ]);
    fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(sent.placed.at(-1)).toEqual({
      itemId: id(2),
      request: { section: 'next_week', after: null },
    });
    fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'ArrowUp', altKey: true });
    await settle();
    expect(sent.placed).toHaveLength(2);
    expect(
      await view.findAllByText('Move to a section first: To plan stays in due order'),
    ).not.toHaveLength(0);
    view.unmount();
  });

  test('Mark done sets the project’s done status, the row leaves, and Undo sends the status it left', async () => {
    const { view, sent } = await visit();
    const row = rowOf(view, 'release notes');
    fireEvent.click(within(row).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(sent.updated[0]).toEqual({
      itemId: id(2),
      request: { status: DONE, expectedUpdatedAt: WHEN },
    });
    const toast = await view.findByText('Moved IZM-2 to Done');
    fireEvent.click(within(must(toast.closest('div'))).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.updated[1]?.request).toMatchObject({ status: TODO });
    view.unmount();
  });

  test('Undo of an item in no project is sent against what its finish left, and one changed since is left and said (#2745)', async () => {
    let answers = 0;
    const { view, sent } = await visit({
      over: {
        updateWorkItem: (_workspaceId, itemId, request) => {
          answers += 1;
          sent.updated.push({ itemId, request });
          return answers === 1
            ? Promise.resolve({
                ...must(ITEMS[3]),
                state: 'done' as const,
                updatedAt: '2026-12-02T09:00:00.000Z',
                previousUpdatedBy: null,
              })
            : Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed.'));
        },
      },
    });
    fireEvent.click(within(rowOf(view, 'Kişisel not')).getByRole('button', { name: 'Mark done' }));
    await settle();
    // By its words: a move's toast from the test before outlives its screen, with an Undo of its own.
    const toast = await view.findByText('Moved “Kişisel not” to Done');
    fireEvent.click(within(must(toast.closest('div'))).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.updated.map(({ request }) => request)).toEqual([
      { state: 'done' },
      { state: 'open', expectedUpdatedAt: '2026-12-02T09:00:00.000Z' },
    ]);
    expect(await view.findByText(/Couldn’t undo the change to “Kişisel not”/)).toBeDefined();
    view.unmount();
  });

  test('an item in no project is finished by its state, and a refusal is said and the row comes back', async () => {
    const { view, sent } = await visit({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed.')),
      },
    });
    fireEvent.click(within(rowOf(view, 'Kişisel not')).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(sent.updated).toEqual([]);
    expect(await view.findByText(/Couldn’t mark “Kişisel not” done/)).toBeDefined();
    expect(rowOf(view, 'Kişisel not')).toBeDefined();
    view.unmount();
  });

  test('the due date’s picker says first that the date changes for everyone on the project', async () => {
    const { view, sent } = await visit();
    fireEvent.click(within(rowOf(view, 'Sözleşme')).getByRole('button', { name: 'Due date' }));
    await settle();
    const picker = await view.findByRole('dialog', { name: 'Due date' });
    expect(picker.textContent).toContain(`Changes the due date for everyone on ${PROJECT.name}`);
    fireEvent.click(within(picker).getByRole('button', { name: /Tomorrow/ }));
    await settle();
    expect(sent.updated).toEqual([
      { itemId: id(1), request: { dueOn: addDays(TODAY, 1), expectedUpdatedAt: WHEN } },
    ]);
    view.unmount();
  });

  test('a section’s add line makes the person’s own item there: Enter adds one, and the blur after it adds no other', async () => {
    const { view, sent } = await visit();
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="next_week"] button')),
    );
    await settle();
    const field = must(main(view).querySelector<HTMLInputElement>('[data-draft-row] input'));
    await person().type(field, 'Yeni iş{Enter}');
    await settle();
    // Enter, then the blur: the title went with Enter, the blur adds nothing more.
    await person().click(must(main(view).querySelector<HTMLElement>('h1')));
    await settle();
    expect(sent.created).toEqual([{ title: 'Yeni iş', assigneeId: IDS.me }]);
    // A title left in the line is added once by leaving it.
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="next_week"] button')),
    );
    await settle();
    await person().type(
      must(main(view).querySelector<HTMLInputElement>('[data-draft-row] input')),
      'İkinci',
    );
    await person().click(must(main(view).querySelector<HTMLElement>('h1')));
    await settle();
    expect(sent.created).toEqual([
      { title: 'Yeni iş', assigneeId: IDS.me },
      { title: 'İkinci', assigneeId: IDS.me },
    ]);
    expect(sent.placed).toEqual([
      { itemId: id(51), request: { section: 'next_week' } },
      { itemId: id(52), request: { section: 'next_week' } },
    ]);
    view.unmount();
  });

  test('a list pasted into a section’s add line is made there: one request to make them, one to place them (D-535)', async () => {
    const { view, sent } = await visit();
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="next_week"] button')),
    );
    await settle();
    await person().click(must(main(view).querySelector('[data-draft-row] input')));
    await person().paste('Bir\nİki');
    await settle();
    await person().click(within(main(view)).getByRole('button', { name: 'Make 2' }));
    await settle();
    expect(sent.created).toEqual([
      { title: 'Bir', assigneeId: IDS.me },
      { title: 'İki', assigneeId: IDS.me },
    ]);
    expect(sent.placed).toEqual([]);
    expect(sent.placedMany.map((many) => many.map((each) => each.section))).toEqual([
      ['next_week', 'next_week'],
    ]);
    view.unmount();
  });

  test('a list made but not placed says that it stays in To plan (D-535)', async () => {
    const { view, sent } = await visit({
      over: { placeMyWorkItems: () => Promise.reject(new ApiError(0, 'NETWORK', 'lost')) },
    });
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="next_week"] button')),
    );
    await settle();
    await person().click(must(main(view).querySelector('[data-draft-row] input')));
    await person().paste('Bir\nİki');
    await person().keyboard('{Enter}');
    await settle();
    expect(sent.created).toHaveLength(2);
    expect(view.getByText(/^2 items were made, but they stay in To plan\./u)).toBeDefined();
    view.unmount();
  });

  test('the add line’s project chip makes the next item in the project chosen', async () => {
    const { view, sent } = await visit();
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="plan"] button')),
    );
    await settle();
    const chip = within(main(view)).getByRole('combobox', { name: 'Project of the new item' });
    await person().selectOptions(chip, PROJECT_ID);
    const field = must(main(view).querySelector<HTMLInputElement>('[data-draft-row] input'));
    await person().type(field, 'Projede iş{Enter}');
    await settle();
    expect(sent.created).toEqual([
      { title: 'Projede iş', assigneeId: IDS.me, projectId: PROJECT_ID },
    ]);
    // Made in To plan: no placement to send.
    expect(sent.placed).toEqual([]);
    view.unmount();
  });

  test('a guest reads and places their items, with boxes to place many but no add line, Mark done or due change, and says why', async () => {
    const { view, sent } = await visit({ guest: true });
    expect(main(view).textContent).toContain(
      'You can read these items and arrange your own sections. Project members change the items.',
    );
    // A guest chooses rows to place them (G1.5b): the bar then offers Move to alone.
    expect(within(rowOf(view, 'Sözleşme')).getByRole('checkbox')).toBeDefined();
    expect(main(view).querySelector('[data-line="add"]')).toBeNull();
    const row = rowOf(view, 'Sözleşme');
    expect(within(row).queryByRole('button', { name: 'Mark done' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Due date' })).toBeNull();
    expect(within(main(view)).queryByRole('button', { name: 'New item' })).toBeNull();
    fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(sent.placed).toHaveLength(1);
    view.unmount();
  });

  test('nothing ever assigned is the first use; nothing open but work done is all done', async () => {
    const first = await visit({ items: [], placements: {} });
    expect(main(first.view).textContent).toContain('Nothing is assigned to you');
    expect(within(main(first.view)).getByRole('link', { name: 'Go to projects' })).toBeDefined();
    expect(first.sent.asked).toEqual([{ state: 'open', limit: 100 }, { limit: 1 }]);
    first.view.unmount();
    const done = await visit({ items: [], placements: {}, hadWork: true });
    expect(main(done.view).textContent).toContain('No open items');
    done.view.unmount();
  });

  test('a list that cannot load says so with Try again, which reads it again', async () => {
    let fail = true;
    const { view } = await visit({
      over: {
        myWork: () =>
          fail
            ? Promise.reject(new ApiError(0, 'NETWORK', 'Down.'))
            : Promise.resolve({ data: [], nextCursor: null, placements: {} }),
      },
    });
    expect(main(view).textContent).toContain('Your items couldn’t load');
    fail = false;
    fireEvent.click(within(main(view)).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(main(view).textContent).toContain('Nothing is assigned to you');
    view.unmount();
  });

  test('the ceiling: ten pages read, the rest said above the list', async () => {
    let page = 0;
    const { view } = await visit({
      over: {
        myWork: (_workspace, query) => {
          // Done lately's own read is not the open list's.
          if (query.state === 'done')
            return Promise.resolve({ data: [], nextCursor: null, placements: {} });
          page += 1;
          const data = Array.from({ length: 100 }, (_, at) => record(page * 1000 + at));
          return Promise.resolve({
            data,
            nextCursor: `c${String(page)}`,
            placements: Object.fromEntries(data.map((each) => [each.id, null])),
          });
        },
      },
    });
    expect(page).toBe(10);
    expect(main(view).textContent).toContain('Showing your first 1,000 open items, by due date');
    view.unmount();
  });

  test('search narrows the rows by title or key; a section with none matching says so', async () => {
    const { view } = await visit();
    await person().type(
      within(main(view)).getByRole('searchbox', { name: 'Search my items' }),
      'izm-3',
    );
    await settle();
    expect(sectionTitles(view)).toEqual(['today:Taşıma firmasına envanteri ilet']);
    expect(main(view).textContent).toContain('No item here matches “izm-3”');
    view.unmount();
  });

  test('a section folds from its chevron or its heading’s Enter, and opens again', async () => {
    const { view } = await visit();
    fireEvent.click(within(main(view)).getByRole('button', { name: 'Collapse Do today' }));
    await settle();
    expect(sectionTitles(view).some((each) => each.startsWith('today'))).toBe(false);
    const head = must(
      main(view).querySelector<HTMLElement>('[data-line="head"][data-section="today"]'),
    );
    fireEvent.keyDown(head, { key: 'Enter' });
    await settle();
    expect(sectionTitles(view).filter((each) => each.startsWith('today'))).toHaveLength(2);
    view.unmount();
  });

  test('Enter on a row opens the item in its project, with its panel', async () => {
    const { view } = await visit();
    fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'Enter' });
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`/projects/p/${PROJECT_ID}?item=${id(1)}`);
    view.unmount();
  });

  test('a drag carries the row straight to a slot of another section, sent after the row above it; Escape puts it back', async () => {
    const { view, sent } = await visit();
    const { lines, restore } = layOut(view);
    try {
      const from = rowOf(view, 'Sözleşme');
      const later = must(lines().find((line) => line.textContent.includes('Kişisel not')));
      const target = lines().indexOf(later) * 48;
      fireEvent.pointerDown(from, { button: 0, pointerType: 'mouse', clientX: 300, clientY: 70 });
      fireEvent.pointerMove(window, { clientX: 320, clientY: 90 });
      fireEvent.pointerMove(window, { clientX: 320, clientY: target + 40 });
      await settle();
      const lifted = must(document.querySelector<HTMLElement>('[data-lifted]'));
      // Straight: a translation only, never the Board's tilt or scale.
      expect(lifted.style.transform).toMatch(/^translate\([\d.-]+px, [\d.-]+px\)$/);
      expect(lifted.textContent).toContain('Do later');
      expect(from.style.opacity).toBe(cssVar('opacity-carried'));
      fireEvent.pointerUp(window, { clientX: 320, clientY: target + 40 });
      await settle();
      expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'later', after: id(4) } }]);
      // Again, and Escape: nothing is sent.
      const again = rowOf(view, 'release notes');
      fireEvent.pointerDown(again, { button: 0, pointerType: 'mouse', clientX: 300, clientY: 100 });
      fireEvent.pointerMove(window, { clientX: 320, clientY: 400 });
      await settle();
      expect(document.querySelector('[data-lifted]')).not.toBeNull();
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.pointerUp(window);
      await settle();
      expect(document.querySelector('[data-lifted]')).toBeNull();
      expect(sent.placed).toHaveLength(1);
    } finally {
      restore();
    }
    view.unmount();
  });

  test('a row held past the list’s edge scrolls the list itself (#2479)', async () => {
    const { view } = await visit();
    const { restore } = layOut(view);
    try {
      const grid = must(main(view).querySelector<HTMLElement>('[role="grid"]'));
      const press = { button: 0, pointerType: 'mouse', clientX: 300, clientY: 70 };
      fireEvent.pointerDown(rowOf(view, 'Sözleşme'), press);
      fireEvent.pointerMove(window, { clientX: 320, clientY: 4000 });
      await settle();
      expect(grid.scrollTop).toBeGreaterThan(0);
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.pointerUp(window);
    } finally {
      restore();
    }
    view.unmount();
  });

  test('a row let go before its last move is drawn lands under the pointer (#1952)', async () => {
    const { view, sent } = await visit();
    const { lines, restore } = layOut(view);
    try {
      const later = must(lines().find((line) => line.textContent.includes('Kişisel not')));
      const over = lines().indexOf(later) * 48 + 40;
      const press = { button: 0, pointerType: 'mouse', clientX: 300, clientY: 70 };
      fireEvent.pointerDown(rowOf(view, 'Sözleşme'), press);
      act(() => {
        for (const [type, y] of [
          ['pointermove', 90],
          ['pointermove', over],
          ['pointerup', over],
        ] as const)
          window.dispatchEvent(new MouseEvent(type, { clientX: 320, clientY: y }));
      });
      await settle();
      expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'later', after: id(4) } }]);
      expect(document.querySelectorAll('[data-lifted]').length).toBe(0);
    } finally {
      restore();
    }
    view.unmount();
  });

  test('a row let go past its last move lands where it was let go; a finger carries none (#1952)', async () => {
    const { view, sent } = await visit();
    const { lines, restore } = layOut(view);
    try {
      const later = must(lines().find((line) => line.textContent.includes('Kişisel not')));
      const over = lines().indexOf(later) * 48 + 40;
      for (const pointerType of ['touch', 'mouse']) {
        const press = { button: 0, pointerType, clientX: 300, clientY: 70 };
        fireEvent.pointerDown(rowOf(view, 'Sözleşme'), press);
        fireEvent.pointerMove(window, { pointerType, clientX: 320, clientY: 90 });
        await settle();
        expect(sent.placed).toEqual([]);
        fireEvent.pointerUp(window, { pointerType, clientX: 320, clientY: over });
        await settle();
      }
      expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'later', after: id(4) } }]);
    } finally {
      restore();
    }
    view.unmount();
  });

  test('a press that does not travel is a click: it opens the item', async () => {
    const { view, sent } = await visit();
    const row = rowOf(view, 'release notes');
    fireEvent.pointerDown(row, { button: 0, pointerType: 'mouse', clientX: 300, clientY: 70 });
    fireEvent.pointerMove(window, { clientX: 302, clientY: 71 });
    fireEvent.pointerUp(window, { clientX: 302, clientY: 71 });
    fireEvent.click(row);
    await settle();
    expect(sent.placed).toEqual([]);
    expect(view.world.history.stack.at(-1)).toContain(`?item=${id(2)}`);
    view.unmount();
  });

  test('a press on the row’s Move to opens its sections, and not the item', async () => {
    const { view } = await visit();
    const before = view.world.history.stack.at(-1);
    await person().click(within(rowOf(view, 'Sözleşme')).getByRole('button', { name: 'Move to' }));
    expect(await view.findByRole('menu')).toBeDefined();
    expect(view.world.history.stack.at(-1)).toBe(before);
  });

  test('on a phone there is no drag: the row opens its sheet, whose Move to page places the item', async () => {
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
      const { view, sent } = await visit();
      fireEvent.click(rowOf(view, 'Sözleşme'));
      await settle();
      const sheet = await view.findByRole('dialog', { name: 'IZM-1' });
      fireEvent.click(within(sheet).getByRole('button', { name: /Move to/ }));
      await settle();
      expect(sheet.textContent).toContain('Only you see where your items sit');
      fireEvent.click(within(sheet).getByRole('button', { name: /Do next week/ }));
      await settle();
      expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'next_week' } }]);
      // The sheet's due page: the date changes for everyone.
      fireEvent.click(
        within(rowOf(view, 'Sözleşme')).getByRole('button', { name: 'More for IZM-1' }),
      );
      await settle();
      const again = await view.findByRole('dialog', { name: 'IZM-1' });
      fireEvent.click(within(again).getByRole('button', { name: /Due date/ }));
      await settle();
      expect(again.textContent).toContain(`Changes the due date for everyone on ${PROJECT.name}`);
      fireEvent.click(within(again).getByRole('button', { name: /No date/ }));
      await settle();
      expect(sent.updated.at(-1)?.request).toMatchObject({ dueOn: null });
      view.unmount();
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', real);
    }
  });

  test('a move the server refuses is said, and the list is read again from the server', async () => {
    const { view, sent } = await visit({
      over: {
        placeMyWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.')),
      },
    });
    fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(await view.findByText('IZM-2 is no longer in your work.')).toBeDefined();
    expect(sent.asked.length).toBeGreaterThan(1);
    view.unmount();
  });

  test('in Turkish the sections and the lede are the design’s words', async () => {
    const { view } = await visit({ locale: 'tr' });
    expect(main(view).textContent).toContain('Planlanacak');
    expect(main(view).textContent).toContain('Bugün yap');
    expect(main(view).textContent).toContain('Gelecek hafta yap');
    expect(main(view).textContent).toContain('Sonra yap');
    expect(main(view).textContent).toContain('Gecikti');
    view.unmount();
  });

  test('Cmd+Z takes back a due date set from its row, which no toast says (D-530)', async () => {
    const { view, sent } = await visit();
    fireEvent.click(within(rowOf(view, 'Sözleşme')).getByRole('button', { name: 'Due date' }));
    await settle();
    const picker = await view.findByRole('dialog', { name: 'Due date' });
    fireEvent.click(within(picker).getByRole('button', { name: /Tomorrow/ }));
    await settle();
    const [asked] = sent.updated;
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(sent.updated).toHaveLength(2);
    expect(sent.updated[1]?.request.dueOn).not.toBe(must(asked).request.dueOn);
    expect(await view.findByText(/^Undone: .*IZM-1/)).toBeDefined();
    view.unmount();
  });

  describe('two changes of an item on their way at once (#3139)', () => {
    type Updating = Parameters<Api['updateWorkItem']>[2];
    const answeredAt = (at: number): string => `2026-12-09T10:00:0${String(at)}.000Z`;
    /** A screen whose server answers when it is told to, the requests by the order they were sent in. */
    const held = async (): Promise<{
      readonly view: Awaited<ReturnType<typeof visit>>['view'];
      readonly goOffline: () => void;
      readonly asked: Updating[];
      readonly take: (at: number) => Promise<void>;
      readonly refuse: (at: number) => Promise<void>;
    }> => {
      const asked: Updating[] = [];
      const of: string[] = [];
      const answers: ReturnType<typeof Promise.withResolvers<ChangedWorkItem>>[] = [];
      const { view, goOffline } = await visit({
        over: {
          updateWorkItem: (_workspace, itemId, request) => {
            asked.push(request);
            of.push(itemId);
            const answer = Promise.withResolvers<ChangedWorkItem>();
            answers.push(answer);
            return answer.promise;
          },
        },
      });
      return {
        view,
        goOffline,
        asked,
        take: async (at): Promise<void> => {
          const { status, dueOn } = must(asked[at]);
          must(answers[at]).resolve({
            ...must(ITEMS.find((each) => each.id === of[at])),
            ...(status === undefined ? {} : { statusId: status, state: 'done' as const }),
            ...(dueOn === undefined ? {} : { dueOn }),
            updatedAt: answeredAt(at),
            previousUpdatedBy: null,
          });
          await settle();
        },
        refuse: async (at): Promise<void> => {
          must(answers[at]).reject(new ApiError(403, 'FORBIDDEN', 'no'));
          await settle();
        },
      };
    };
    type Held = Awaited<ReturnType<typeof held>>;
    const TITLE = 'Taşıma';
    const WAS = addDays(TODAY, 3);
    const due = async ({ view }: Held, on: HTMLElement, name: RegExp): Promise<void> => {
      fireEvent.click(within(on).getByRole('button', { name: 'Due date' }));
      await settle();
      const picker = must((await view.findAllByRole('dialog', { name: 'Due date' })).at(-1));
      fireEvent.click(within(picker).getByRole('button', { name }));
      await settle();
    };
    /** Presses Undo, and answers it: one left without an answer holds up the next test's. */
    const undo = async (world: Held, press: () => void): Promise<void> => {
      press();
      await settle();
      await world.take(world.asked.length - 1);
    };
    const byKey = (): void => {
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    };
    const inToast = async ({ view }: Held, words: string): Promise<() => void> => {
      const toast = must((await view.findAllByText(words)).at(-1));
      const button = within(must(toast.closest('div'))).getByRole('button', { name: 'Undo' });
      return (): void => {
        fireEvent.click(button);
      };
    };

    test('the second’s Undo puts back the date the server held, the first refused', async () => {
      const world = await held();
      await due(world, rowOf(world.view, TITLE), /Tomorrow/);
      await due(world, rowOf(world.view, TITLE), /No date/);
      await world.refuse(0);
      await world.take(1);
      await undo(world, byKey);
      expect(world.asked.map(({ dueOn }) => dueOn)).toEqual([addDays(TODAY, 1), null, WAS]);
      world.view.unmount();
    });

    test.each([
      ['an item in a project', TITLE, WHEN],
      ['one in no project', 'Kişisel not', undefined],
    ])(
      'of %s, the second is sent once the first is answered, shows all along, and goes back to it',
      async (_of, title, seen) => {
        const world = await held();
        const words = (): string => rowOf(world.view, title).textContent;
        await due(world, rowOf(world.view, title), /Tomorrow/);
        const first = words();
        await due(world, rowOf(world.view, title), /Today/);
        const second = words();
        expect(second).not.toBe(first);
        expect(world.asked).toHaveLength(1);
        // Nor is the list read under the second, which would draw the item without it.
        await world.take(0);
        expect(words()).toBe(second);
        world.goOffline();
        await world.take(1);
        expect(words()).toBe(second);
        await undo(world, byKey);
        expect(world.asked).toEqual([
          {
            dueOn: addDays(TODAY, 1),
            ...(seen === undefined ? {} : { expectedUpdatedAt: seen }),
          },
          { dueOn: TODAY, ...(seen === undefined ? {} : { expectedUpdatedAt: answeredAt(0) }) },
          { dueOn: addDays(TODAY, 1), expectedUpdatedAt: answeredAt(1) },
        ]);
        world.view.unmount();
      },
    );

    test('a date set from the bar over one of the row on its way waits for it, and goes back to it', async () => {
      const world = await held();
      await due(world, rowOf(world.view, TITLE), /Tomorrow/);
      fireEvent.click(within(rowOf(world.view, TITLE)).getByRole('checkbox'));
      await settle();
      await due(world, world.view.getByRole('toolbar', { name: 'Selected items' }), /No date/);
      expect(world.asked).toHaveLength(1);
      await world.take(0);
      await world.take(1);
      await undo(world, await inToast(world, 'Due date taken off 1 item'));
      expect(world.asked).toEqual([
        { dueOn: addDays(TODAY, 1), expectedUpdatedAt: WHEN },
        { dueOn: null, expectedUpdatedAt: answeredAt(0) },
        { dueOn: addDays(TODAY, 1), expectedUpdatedAt: answeredAt(1) },
      ]);
      world.view.unmount();
    });

    test('the first refused, the row keeps the second’s date; both refused, it has the date it had', async () => {
      const world = await held();
      // The list is not read again: the row is what this page makes of the answers.
      world.goOffline();
      const dueWords = (): string => rowOf(world.view, TITLE).textContent;
      const had = dueWords();
      await due(world, rowOf(world.view, TITLE), /Tomorrow/);
      await due(world, rowOf(world.view, TITLE), /Today/);
      const second = dueWords();
      expect(second).not.toBe(had);
      await world.refuse(0);
      expect(dueWords()).toBe(second);
      await world.refuse(1);
      expect(dueWords()).toBe(had);
      world.view.unmount();
    });

    test('marked done twice, the first refused, Undo sends the status the server held', async () => {
      const world = await held();
      for (let time = 0; time < 2; time += 1) {
        fireEvent.click(
          within(rowOf(world.view, TITLE)).getByRole('button', { name: 'Mark done' }),
        );
        await settle();
      }
      await world.refuse(0);
      await world.take(1);
      await undo(world, await inToast(world, 'Moved IZM-3 to Done'));
      expect(world.asked.map(({ status }) => status)).toEqual([DONE, DONE, TODO]);
      world.view.unmount();
    });

    test('a date set from the bar over a refused one of the row goes back to the date the server held', async () => {
      const world = await held();
      await due(world, rowOf(world.view, TITLE), /Tomorrow/);
      fireEvent.click(within(rowOf(world.view, TITLE)).getByRole('checkbox'));
      await settle();
      await due(world, world.view.getByRole('toolbar', { name: 'Selected items' }), /No date/);
      await world.refuse(0);
      await world.take(1);
      await undo(world, await inToast(world, 'Due date taken off 1 item'));
      expect(world.asked.map(({ dueOn }) => dueOn)).toEqual([addDays(TODAY, 1), null, WAS]);
      world.view.unmount();
    });
  });

  test('Cmd+Z leaves an item that has been moved on in another tab since, and says so (D-530)', async () => {
    const { view, sent } = await visit();
    fireEvent.keyDown(rowOf(view, 'Taşıma'), { key: 'm' });
    await settle();
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitemradio', { name: /Do next week/ }),
    );
    await settle();
    const { placed } = sent;
    const before = placed.length;
    act(() => {
      view.world.client.setQueryData<MyWorkRead>(keys.myWork(IDS.workspace), (read) =>
        read === undefined
          ? read
          : applyMove(read, { kind: 'place', itemId: id(3), request: { section: 'later' } }),
      );
    });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await settle();
    expect(placed).toHaveLength(before);
    expect(await view.findByText('IZM-3 was not put back: it changed meanwhile')).toBeDefined();
    view.unmount();
  });

  describe.each([
    ['of one', false],
    ['of many', true],
  ])('Undo of a move %s, the list let go of by the cache since', (_what, isMany) => {
    /** Moved to Do next week, then the page's copy of the list is gone, as minutes on another screen have it. */
    const movedAndLetGo = async (): ReturnType<typeof visit> => {
      const world = await visit();
      const { view } = world;
      if (isMany) {
        for (const title of ['Taşıma', 'release notes'])
          fireEvent.click(within(rowOf(view, title)).getByRole('checkbox'));
        await settle();
        const bar = view.getByRole('toolbar', { name: 'Selected items' });
        fireEvent.pointerDown(within(bar).getByRole('button', { name: 'Move to' }), { button: 0 });
      } else fireEvent.keyDown(rowOf(view, 'Taşıma'), { key: 'm' });
      await settle();
      const role = isMany ? 'menuitem' : 'menuitemradio';
      fireEvent.click(
        within(await view.findByRole('menu')).getByRole(role, { name: /Do next week/ }),
      );
      await settle();
      view.world.client.removeQueries({ queryKey: keys.myWork(IDS.workspace) });
      return world;
    };

    test('reads it again and puts back (D-530)', async () => {
      const { view, sent } = await movedAndLetGo();
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
      await settle();
      if (isMany)
        expect(sent.placedMany.at(-1)).toEqual([
          { itemId: id(2), section: 'today' },
          { itemId: id(3), section: 'today' },
        ]);
      else expect(sent.placed.at(-1)?.request.section).toBe('today');
      expect(view.queryByText(/changed meanwhile/)).toBeNull();
      view.unmount();
    });

    test('says that nothing was put back, and why, where it cannot be read', async () => {
      const { view, sent, goOffline } = await movedAndLetGo();
      const before = [sent.placed.length, sent.placedMany.length];
      goOffline();
      fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
      await settle();
      expect([sent.placed.length, sent.placedMany.length]).toEqual(before);
      expect(
        view.getByText(isMany ? /^Nothing was put back\. ./u : /^IZM-3 was not put back: ./u),
      ).toBeDefined();
      expect(view.queryByText(/changed meanwhile/)).toBeNull();
      view.unmount();
    });
  });

  test('Undo of a move out of a section puts it back beside the row it had above it', async () => {
    const { view, sent } = await visit();
    const row = rowOf(view, 'Taşıma');
    fireEvent.keyDown(row, { key: 'm' });
    await settle();
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitemradio', { name: /Do next week/ }),
    );
    await settle();
    const toast = await view.findByText('Moved IZM-3 to Do next week');
    fireEvent.click(within(must(toast.closest('div'))).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.placed.at(-1)).toEqual({
      itemId: id(3),
      request: { section: 'today', after: id(2) },
    });
    view.unmount();
  });

  test('the boxes choose rows, one or every one; the quick Open opens the item', async () => {
    const { view } = await visit();
    const row = rowOf(view, 'Sözleşme');
    const box = within(row).getByRole('checkbox');
    fireEvent.click(box);
    await settle();
    expect(box.getAttribute('aria-checked')).toBe('true');
    const all = within(main(view)).getByRole('checkbox', { name: 'Select every item shown' });
    expect(all.getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(all);
    await settle();
    expect(all.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(all);
    await settle();
    expect(all.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(within(row).getByRole('button', { name: 'Open item' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`?item=${id(1)}`);
    view.unmount();
  });

  test('the heading’s + opens its add line, Enter on an add line too, and a folded heading opens with →', async () => {
    const { view } = await visit();
    const head = must(
      main(view).querySelector<HTMLElement>('[data-line="head"][data-section="later"]'),
    );
    fireEvent.click(within(head).getByRole('button', { name: 'Add item to Do later' }));
    await settle();
    expect(main(view).querySelector('[data-draft-row]')).not.toBeNull();
    fireEvent.keyDown(must(main(view).querySelector('[data-draft-row] input')), { key: 'Escape' });
    await settle();
    const add = must(
      main(view).querySelector<HTMLElement>('[data-line="add"][data-section="today"]'),
    );
    fireEvent.keyDown(add, { key: 'Enter' });
    await settle();
    expect(main(view).querySelector('[data-draft-row]')).not.toBeNull();
    fireEvent.keyDown(must(main(view).querySelector('[data-draft-row] input')), { key: 'Escape' });
    await settle();
    const today = must(
      main(view).querySelector<HTMLElement>('[data-line="head"][data-section="today"]'),
    );
    act(() => {
      today.focus();
    });
    fireEvent.keyDown(today, { key: 'ArrowLeft' });
    await settle();
    expect(sectionTitles(view).some((each) => each.startsWith('today'))).toBe(false);
    fireEvent.keyDown(
      must(main(view).querySelector<HTMLElement>('[data-line="head"][data-section="today"]')),
      {
        key: 'ArrowRight',
      },
    );
    await settle();
    expect(sectionTitles(view).filter((each) => each.startsWith('today'))).toHaveLength(2);
    view.unmount();
  });

  test('a step into a folded section opens it; at a desk Shift+F10 opens the row’s menu, whose Move to opens the sections', async () => {
    const { view, sent } = await visit();
    fireEvent.click(within(main(view)).getByRole('button', { name: 'Collapse Do next week' }));
    await settle();
    fireEvent.keyDown(rowOf(view, 'Taşıma'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(sent.placed.at(-1)?.request).toEqual({ section: 'next_week', after: null });
    expect(sectionTitles(view)).toContain('next_week:Taşıma firmasına envanteri ilet');
    fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'F10', shiftKey: true });
    await settle();
    fireEvent.click(
      within(await view.findByRole('menu', { name: 'More for IZM-1' })).getByRole('menuitem', {
        name: 'Move to',
      }),
    );
    await settle();
    expect((await view.findByRole('menu')).textContent).toContain(
      'Only you see where your items sit',
    );
    view.unmount();
  });

  test('Alt+arrow from a row’s own button is still the row’s move, never the next unread conversation', async () => {
    const { view, sent } = await visit();
    const due = within(rowOf(view, 'release notes')).getByRole('button', { name: 'Due date' });
    fireEvent.keyDown(due, { key: 'ArrowDown', altKey: true });
    // A held key's repeats move nothing more.
    fireEvent.keyDown(due, { key: 'ArrowDown', altKey: true, repeat: true });
    await settle();
    expect(sent.placed).toEqual([{ itemId: id(2), request: { section: 'today', after: id(3) } }]);
    view.unmount();
  });

  test('Alt+arrow held on a focused row moves it one place: the key’s repeats send nothing more', async () => {
    const { view, sent } = await visit();
    const row = rowOf(view, 'release notes');
    row.focus();
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true, repeat: true });
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true, repeat: true });
    await settle();
    expect(sent.placed).toEqual([{ itemId: id(2), request: { section: 'today', after: id(3) } }]);
    expectFocusOn(rowOf(view, 'release notes'));
    view.unmount();
  });

  test('on a phone the menu key opens the row’s sheet: its due page, Back, Mark done, Open item', async () => {
    await onPhone(async () => {
      const { view, sent } = await visit();
      fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'F10', shiftKey: true });
      await settle();
      const sheet = await view.findByRole('dialog', { name: 'IZM-1' });
      fireEvent.click(within(sheet).getByRole('button', { name: /Due date/ }));
      await settle();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Back' }));
      await settle();
      fireEvent.click(within(sheet).getByRole('button', { name: 'Mark done' }));
      await settle();
      expect(sent.updated.at(-1)?.request).toMatchObject({ status: DONE });
      fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'ContextMenu' });
      await settle();
      fireEvent.click(
        within(await view.findByRole('dialog', { name: 'IZM-2' })).getByRole('button', {
          name: 'Open item',
        }),
      );
      await settle();
      expect(view.world.history.stack.at(-1)).toContain(`?item=${id(2)}`);
      view.unmount();
    });
  });

  test('an item made but not placed stays in To plan and is said so; it is never made again', async () => {
    const { view, sent } = await visit({
      over: {
        placeMyWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'Down.')),
      },
    });
    fireEvent.click(
      must(main(view).querySelector('[data-line="add"][data-section="today"] button')),
    );
    await settle();
    await person().type(
      must(main(view).querySelector<HTMLInputElement>('[data-draft-row] input')),
      'Yarım{Enter}',
    );
    await settle();
    expect(sent.created).toHaveLength(1);
    expect(await view.findByText(/“Yarım” was made, but it stays in To plan/)).toBeDefined();
    view.unmount();
  });

  test('a due date refused is said, and the row keeps the date it had', async () => {
    const { view } = await visit({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed.')),
      },
    });
    fireEvent.click(within(rowOf(view, 'Taşıma')).getByRole('button', { name: 'Due date' }));
    await settle();
    fireEvent.click(
      within(await view.findByRole('dialog', { name: 'Due date' })).getByRole('button', {
        name: /No date/,
      }),
    );
    await settle();
    expect(await view.findByText(/Couldn’t change the due date of IZM-3/)).toBeDefined();
    view.unmount();
  });

  test('the projects’ shape that cannot be read says so with Retry', async () => {
    let fail = true;
    const { view } = await visit({
      over: {
        project: () =>
          fail ? Promise.reject(new ApiError(0, 'NETWORK', 'Down.')) : Promise.resolve(PROJECT),
      },
    });
    await settle();
    expect(main(view).textContent).toContain('Your items couldn’t load');
    fail = false;
    fireEvent.click(within(main(view)).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(rowOf(view, 'Sözleşme').textContent).toContain('IZM-1');
    view.unmount();
  });

  test('a read that failed says whose the failure was: ours with its Request ID, the connection only when it was the connection', async () => {
    const serverDown = new ApiError(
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
      '7f3a21c9-0b4e-4d2a-9c11-5e6f7a8b9c0d',
    );
    const ours = await visit({ over: { myWork: () => Promise.reject(serverDown) } });
    await settle();
    // The toasts of the tests before stay in the page: the failure is read from its own alert.
    const failureOf = (view: typeof ours.view): string =>
      within(main(view))
        .getAllByRole('alert')
        .map((alert) => alert.textContent)
        .find((words) => words.startsWith('Your items couldn’t load')) ?? '';
    const said = failureOf(ours.view);
    expect(said).toContain('Your items couldn’t load');
    expect(said).toContain('Something went wrong on our side.');
    expect(said).not.toContain('connection');
    expect(said).toContain('7f3a21c9');
    // A failed read is not still coming: nothing of the waiting shape stays beside the failure.
    expect(main(ours.view).querySelector('.skeleton-shimmer')).toBeNull();
    ours.view.unmount();
    const offline = await visit({
      over: { myWork: () => Promise.reject(new ApiError(0, 'NETWORK', 'Down.')) },
    });
    await settle();
    expect(failureOf(offline.view)).toContain('Check your connection');
    offline.view.unmount();
  });

  test('once the list has landed, nothing of its waiting shape stays (D-441)', async () => {
    const landed = await visit();
    await settle();
    expect(main(landed.view).querySelector('.skeleton-shimmer')).toBeNull();
    landed.view.unmount();
  });

  test('New item opens the dialog over the screen, the person’s own; closed, the address is the screen’s again', async () => {
    const { view } = await visit({ over: { members: () => Promise.resolve([]) } });
    fireEvent.click(within(main(view)).getByRole('button', { name: 'New item' }));
    await settle();
    const dialog = await view.findByRole('dialog', { name: 'New item' });
    expect(view.world.history.stack.at(-1)).toContain('/projects/mine?new=item');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/mine');
    view.unmount();
  });

  test('a key with a modifier on a row is not the row’s: Ctrl+M opens no menu', async () => {
    const { view } = await visit();
    fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'm', ctrlKey: true });
    await settle();
    expect(view.queryByRole('menu')).toBeNull();
    view.unmount();
  });

  test('the sheet of an item in no project says its date changes for everyone who sees it; a quick day sets it; Escape closes it', async () => {
    await onPhone(async () => {
      const { view, sent } = await visit();
      fireEvent.keyDown(rowOf(view, 'Kişisel not'), { key: 'ContextMenu' });
      await settle();
      const sheet = await view.findByRole('dialog', { name: '“Kişisel not”' });
      fireEvent.click(within(sheet).getByRole('button', { name: /Due date/ }));
      await settle();
      expect(sheet.textContent).toContain('Changes the due date for everyone who can see it');
      fireEvent.click(within(sheet).getByRole('button', { name: /Tomorrow/ }));
      await settle();
      expect(sent.updated.at(-1)).toEqual({ itemId: id(4), request: { dueOn: addDays(TODAY, 1) } });
      fireEvent.keyDown(rowOf(view, 'Kişisel not'), { key: 'ContextMenu' });
      await settle();
      fireEvent.keyDown(await view.findByRole('dialog', { name: '“Kişisel not”' }), {
        key: 'Escape',
      });
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
      view.unmount();
    });
  });

  test('a guest’s sheet has Move to and Open only', async () => {
    await onPhone(async () => {
      const { view } = await visit({ guest: true });
      fireEvent.keyDown(rowOf(view, 'Sözleşme'), { key: 'ContextMenu' });
      await settle();
      const sheet = await view.findByRole('dialog', { name: 'IZM-1' });
      expect(within(sheet).queryByRole('button', { name: 'Mark done' })).toBeNull();
      expect(within(sheet).queryByRole('button', { name: /Due date/ })).toBeNull();
      expect(within(sheet).getByRole('button', { name: /Move to/ })).toBeDefined();
      view.unmount();
    });
  });

  test('one project that cannot be read is said with Retry, never drawn as items in no project', async () => {
    const other = id(701);
    const { view } = await visit({
      items: [...ITEMS, record(5, { projectId: other, title: 'Başka projenin işi' })],
      placements: { ...PLACEMENTS, [id(5)]: null },
      over: {
        project: (_workspace, projectId) =>
          projectId === other
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve(PROJECT),
      },
    });
    await settle();
    expect(main(view).textContent).toContain('Your items couldn’t load');
    expect(main(view).querySelector('[data-item-row]')).toBeNull();
    view.unmount();
  });

  test('while the projects the rows name are read, the frame waits as a skeleton', async () => {
    let answer: (detail: typeof PROJECT) => void = () => undefined;
    const pending = new Promise<typeof PROJECT>((resolve) => {
      answer = resolve;
    });
    await clearToasts();
    const session = aSession();
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/projects/mine',
      api: aSignedInApi({
        me: () =>
          Promise.resolve({
            ...session,
            modules: ['chat', 'projects'],
          } satisfies MeResponse),
        project: () => pending,
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: 4 }),
        myWork: () =>
          Promise.resolve({ data: [...ITEMS], nextCursor: null, placements: { ...PLACEMENTS } }),
      }),
    });
    await settle();
    await settle();
    expect(view.getByRole('main').querySelector('[data-item-row]')).toBeNull();
    expect(view.getByRole('main').textContent).toContain('Loading your items');
    await act(async () => {
      answer(PROJECT);
      await Promise.resolve();
    });
    await settle();
    expect(view.getByRole('main').querySelector('[data-item-row]')).not.toBeNull();
    view.unmount();
  });

  test('the first draw waits for every project the rows name, one read and another still on its way', async () => {
    const other = id(701);
    let answer: (detail: typeof PROJECT) => void = () => undefined;
    const late = new Promise<typeof PROJECT>((resolve) => {
      answer = resolve;
    });
    await clearToasts();
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/projects/mine',
      api: aSignedInApi({
        me: () =>
          Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] } satisfies MeResponse),
        project: (_workspace, projectId) => (projectId === other ? late : Promise.resolve(PROJECT)),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: 5 }),
        myWork: () =>
          Promise.resolve({
            data: [...ITEMS, record(5, { projectId: other, title: 'Başka projenin işi' })],
            nextCursor: null,
            placements: { ...PLACEMENTS, [id(5)]: null },
          }),
      }),
    });
    await settle();
    await settle();
    expect(view.getByRole('main').querySelector('[data-item-row]')).toBeNull();
    await act(async () => {
      answer({ ...PROJECT, id: other, key: 'OTH', name: 'Başka proje' });
      await Promise.resolve();
    });
    await settle();
    const row = must(
      [...view.getByRole('main').querySelectorAll<HTMLElement>('[data-item-row]')].find((each) =>
        each.textContent.includes('Başka projenin işi'),
      ),
    );
    expect(row.textContent).toContain('OTH-5');
    expect(row.textContent).toContain('Başka proje');
    view.unmount();
  });

  test('Move to opened by the pointer leaves the focus and the list where they are; opened by M, the focus follows the item', async () => {
    const { view } = await visit();
    const row = rowOf(view, 'Sözleşme');
    fireEvent.pointerDown(within(row).getByRole('button', { name: 'Move to' }), { button: 0 });
    await settle();
    const menu = await view.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Do later/ }));
    await settle();
    expect(document.activeElement?.getAttribute('data-item')).not.toBe(id(1));
    const again = rowOf(view, 'release notes');
    act(() => {
      again.focus();
    });
    fireEvent.keyDown(again, { key: 'm' });
    await settle();
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitemradio', { name: /Do later/ }),
    );
    await settle();
    await settle();
    expect(document.activeElement?.getAttribute('data-item')).toBe(id(2));
    view.unmount();
  });
});

describe('My work’s bar for chosen rows (G1.5b)', () => {
  const bar = (view: Awaited<ReturnType<typeof visit>>['view']): HTMLElement =>
    view.getByRole('toolbar', { name: 'Selected items' });
  const noBar = (view: Awaited<ReturnType<typeof visit>>['view']): boolean =>
    view.queryByRole('toolbar', { name: 'Selected items' }) === null;
  const choose = async (
    view: Awaited<ReturnType<typeof visit>>['view'],
    ...titles: readonly string[]
  ): Promise<void> => {
    for (const title of titles) fireEvent.click(within(rowOf(view, title)).getByRole('checkbox'));
    await settle();
  };
  const toastOf = async (
    view: Awaited<ReturnType<typeof visit>>['view'],
    words: string | RegExp,
  ): Promise<HTMLElement> =>
    // The newest toast with these words: one of the test before may still be sinking away (`LEAVE_MS`).
    must((await view.findAllByText(words)).at(-1)?.closest('div'));

  test('Ctrl A on a section’s heading chooses that section’s rows, and Escape there lets them go', async () => {
    const { view } = await visit();
    const head = must(
      main(view).querySelector<HTMLElement>('[data-line="head"][data-section="today"]'),
    );
    fireEvent.keyDown(head, { key: 'a', ctrlKey: true });
    await settle();
    expect(within(bar(view)).getByRole('status').textContent).toBe('2 selected');
    fireEvent.keyDown(head, { key: 'Escape' });
    await settle();
    expect(noBar(view)).toBe(true);
    view.unmount();
  });

  test('a row’s menu asks for its Move to menu, which opens at the row', async () => {
    const { view } = await visit();
    fireEvent.contextMenu(rowOf(view, 'Sözleşme'), { clientX: 200, clientY: 100 });
    const menu = await view.findByRole('menu', { name: 'More for IZM-1' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Move to/ }));
    await settle();
    // One menu now, the row's own, with the sections to move to.
    expect(
      within(view.getByRole('menu')).getByRole('menuitemradio', { name: /Do today/ }),
    ).toBeDefined();
    view.unmount();
  });

  test('stands with one row chosen: the count, said to a screen reader, Mark done, Due date, Move to and Clear; Escape lets them go', async () => {
    const { view } = await visit();
    expect(noBar(view)).toBe(true);
    await choose(view, 'Sözleşme', 'release notes');
    const shown = bar(view);
    expect(within(shown).getByRole('status').textContent).toBe('2 selected');
    for (const name of ['Mark done', 'Due date', 'Move to', 'Clear selection'])
      expect(within(shown).getByRole('button', { name })).toBeDefined();
    fireEvent.keyDown(within(shown).getByRole('button', { name: 'Mark done' }), { key: 'Escape' });
    await settle();
    expect(noBar(view)).toBe(true);
    await expectNoAxeViolations(main(view));
    view.unmount();
  });

  test('Mark done finishes every chosen item, said once with one Undo that sends each back', async () => {
    const { view, sent } = await visit();
    await choose(view, 'release notes', 'Kişisel not');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(
      sent.updated.map((each) => [each.itemId, each.request.status ?? each.request.state]),
    ).toEqual([
      [id(2), DONE],
      [id(4), 'done'],
    ]);
    // One request for them all, however many (D-511).
    expect(sent.manyRequests).toEqual([2]);
    expect(noBar(view)).toBe(true);
    const toast = await toastOf(view, 'Marked 2 items done');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(
      sent.updated.slice(2).map((each) => [each.itemId, each.request.status ?? each.request.state]),
    ).toEqual([
      [id(2), TODO],
      [id(4), 'open'],
    ]);
    // Undo sends each as the server answered it, one in no project too, so a change made since is not overwritten.
    expect(sent.updated.slice(2).map((each) => each.request.expectedUpdatedAt)).toEqual([
      '2026-12-09T10:00:00.000Z',
      '2026-12-09T10:00:00.000Z',
    ]);
    expect(sent.manyRequests).toEqual([2, 2]);
    view.unmount();
  });

  test('an item under another is finished before it and put back after it, whichever was chosen first', async () => {
    const { view, sent } = await visit({
      items: [record(1), record(2, { parentId: id(1), depth: 2 })],
      placements: { [id(1)]: null, [id(2)]: null },
    });
    await choose(view, 'Item 1', 'Item 2');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    const toast = await toastOf(view, 'Marked 2 items done');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.updated.map((each) => each.itemId)).toEqual([id(2), id(1), id(1), id(2)]);
    view.unmount();
  });

  test('an item somebody else had finished already is not this change’s: it is not counted, and Undo leaves it', async () => {
    const asked: string[][] = [];
    const { view } = await visit({
      over: {
        changeWorkItems: (_workspace, { changes }) => {
          asked.push(changes.map((each) => each.itemId));
          return Promise.resolve({
            results: changes.map(({ itemId }) => ({
              itemId,
              outcome: itemId === id(3) ? ('unchanged' as const) : ('changed' as const),
              updatedAt: WHEN,
            })),
          });
        },
      },
    });
    await choose(view, 'release notes', 'Taşıma');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(noBar(view)).toBe(true);
    const toast = await toastOf(view, 'Marked 1 item done');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(asked).toEqual([[id(2), id(3)], [id(2)]]);
    view.unmount();
  });

  test('a change whose answer never came is asked again once, then said as not known, and kept chosen', async () => {
    let requests = 0;
    const { view } = await visit({
      over: {
        changeWorkItems: () => {
          requests += 1;
          return Promise.reject(new ApiError(0, 'NETWORK', 'lost'));
        },
      },
    });
    await choose(view, 'release notes', 'Taşıma');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(requests).toBe(2);
    const said = must((await view.findAllByText(wholeLine(/Unknown: IZM-2 and IZM-3/))).at(-1));
    expect(said.textContent).toContain('Check your connection');
    expect(view.queryByText('Nothing was changed')).toBeNull();
    expect(within(bar(view)).getByRole('status').textContent).toBe('2 selected');
    view.unmount();
  });

  test('Clear or Escape on the bar gives the focus back to the chosen row last focused, else to the first row', async () => {
    const { view } = await visit();
    const row = rowOf(view, 'release notes');
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: ' ' });
    await choose(view, 'Taşıma');
    const clear = within(bar(view)).getByRole('button', { name: 'Clear selection' });
    act(() => {
      clear.focus();
    });
    fireEvent.click(clear);
    await settle();
    expect(noBar(view)).toBe(true);
    expectFocusOn(rowOf(view, 'release notes'));
    // No chosen row was focused: the first row takes it.
    await choose(view, 'Taşıma');
    const done = within(bar(view)).getByRole('button', { name: 'Mark done' });
    act(() => {
      done.focus();
    });
    fireEvent.keyDown(done, { key: 'Escape' });
    await settle();
    expect(noBar(view)).toBe(true);
    expectFocusOn(rowOf(view, 'Sözleşme'));
    view.unmount();
  });

  test('a change that lets every chosen row go gives the focus to a row, not the page', async () => {
    const { view } = await visit();
    await choose(view, 'release notes', 'Taşıma');
    const done = within(bar(view)).getByRole('button', { name: 'Mark done' });
    act(() => {
      done.focus();
    });
    fireEvent.click(done);
    await settle();
    await settle();
    expect(noBar(view)).toBe(true);
    expect(document.activeElement?.hasAttribute('data-item-row')).toBe(true);
    view.unmount();
  });

  test('a partial failure is said honestly: how many of how many, the rest kept chosen with Retry', async () => {
    let refuse = true;
    const { view, sent } = await visit({
      over: {
        updateWorkItem: (_workspace, itemId, request) => {
          sent.updated.push({ itemId, request });
          if (itemId === id(3) && refuse)
            return Promise.reject(
              new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed by someone else'),
            );
          return Promise.resolve({
            ...must(ITEMS.find((each) => each.id === itemId)),
            statusId: DONE,
            state: 'done',
            previousUpdatedBy: null,
          } satisfies ChangedWorkItem);
        },
      },
    });
    await choose(view, 'release notes', 'Taşıma');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(await view.findByText('Marked 1 of 2 done, 1 could not be changed')).toBeDefined();
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    expect(bar(view).textContent).toContain('1 could not be changed');
    expect(within(rowOf(view, 'Taşıma')).getByRole('checkbox').getAttribute('aria-checked')).toBe(
      'true',
    );
    // A row chosen since is not sent the old change by Retry: only the one it could not change.
    await choose(view, 'Sözleşme');
    expect(bar(view).textContent).toContain('1 could not be changed');
    refuse = false;
    const before = sent.updated.length;
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(sent.updated.slice(before)).toEqual([
      { itemId: id(3), request: { status: DONE, expectedUpdatedAt: WHEN } },
    ]);
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    expect(bar(view).textContent).not.toContain('could not be changed');
    view.unmount();
  });

  test('a session over on the way stops the change there: the rest is said with why and kept chosen', async () => {
    const many = Array.from({ length: 12 }, (_, at) =>
      record(20 + at, { title: `Görev ${String(20 + at)}` }),
    );
    const { view, sent } = await visit({
      items: many,
      placements: Object.fromEntries(many.map((each) => [each.id, null])),
      over: {
        // Too large as one, so it goes in halves; the session ends between them.
        updateWorkItem: (_workspace, itemId, request) => {
          sent.updated.push({ itemId, request });
          if (sent.updated.length === 1)
            return Promise.reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Too large'));
          return sent.updated.length > 7
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.'))
            : Promise.resolve({
                ...must(many.find((each) => each.id === itemId)),
                statusId: DONE,
                state: 'done',
                previousUpdatedBy: null,
              } satisfies ChangedWorkItem);
        },
      },
    });
    await choose(view, ...many.map((each) => each.title));
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    const toast = await toastOf(view, /Marked 6 of 12 done, 6 could not be changed/);
    expect(toast.textContent).toContain('and 3 more. Your session ended.');
    expect(sent.manyRequests).toEqual([12, 6, 6]);
    expect(within(bar(view)).getByRole('status').textContent).toBe('6 selected');
    // Never sent, so drawn as it was again.
    expect(rowOf(view, 'Görev 31')).toBeDefined();
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await settle();
    const undone = await toastOf(view, /Nothing was put back/);
    expect(undone.textContent).toContain('Your session ended. Sign in again to carry on.');
    view.unmount();
  });

  test('Due date sets the day on the chosen items, says first that it changes it for everyone, and refuses one that starts after it', async () => {
    const day = addDays(TODAY, 5);
    const { view, sent } = await visit({
      items: [
        ...ITEMS.slice(0, 3),
        record(5, { title: 'Starts later', startsOn: addDays(TODAY, 9) }),
      ],
      placements: { ...PLACEMENTS, [id(5)]: null },
    });
    await choose(view, 'Sözleşme', 'Starts later');
    const picker = await typeDay(within(bar(view)), 'Due date', day);
    expect(picker.textContent).toContain(
      'Changes the due date for everyone on these items’ projects',
    );
    await settle();
    expect(sent.updated).toEqual([
      { itemId: id(1), request: { dueOn: day, expectedUpdatedAt: WHEN } },
    ]);
    const toast = await toastOf(view, /Changed the due date of 1 of 2, 1 could not be changed/);
    expect(toast.textContent).toContain('it starts after that day');
    // The refused one stays chosen, as every row a change could not change does.
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    expect(
      within(rowOf(view, 'Starts later')).getByRole('checkbox').getAttribute('aria-checked'),
    ).toBe('true');
    view.unmount();
  });

  test('Tab leaves the bar’s Move to: the menu closes and nothing is moved', async () => {
    const { view, sent } = await visit();
    await choose(view, 'Sözleşme', 'release notes');
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    const menu = await view.findByRole('menu');
    fireEvent.keyDown(menu, { key: 'Tab' });
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    expect(sent.placedMany).toEqual([]);
    view.unmount();
  });

  test('Move to says first that only the person sees it, sends one bulk placement, and Undo puts each back in its section', async () => {
    const { view, sent } = await visit();
    await choose(view, 'Sözleşme', 'release notes');
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    const menu = await view.findByRole('menu');
    expect(menu.textContent).toContain('Only you see where your items sit');
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Do later/ }));
    await settle();
    expect(sent.placedMany).toEqual([
      [
        { itemId: id(1), section: 'later' },
        { itemId: id(2), section: 'later' },
      ],
    ]);
    expect(sectionTitles(view).filter((each) => each.startsWith('later'))).toHaveLength(3);
    const toast = await toastOf(view, 'Moved 2 items to Do later');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(sent.placedMany.at(-1)).toEqual([
      { itemId: id(1), section: null },
      { itemId: id(2), section: 'today' },
    ]);
    expect(sectionTitles(view).filter((each) => each.startsWith('plan'))).toEqual([
      'plan:Sözleşme taslağını hazırla',
    ]);
    view.unmount();
  });

  test('in a list with no room for it, Move to is in “⋯” with its note, and moves the chosen items (#2520)', async () => {
    const room = barRoom(300);
    try {
      const { view, sent } = await visit();
      await choose(view, 'Sözleşme');
      expect(within(bar(view)).getByRole('button', { name: 'Mark done' })).toBeDefined();
      expect(within(bar(view)).queryByRole('button', { name: 'Move to' })).toBeNull();
      await person().click(within(bar(view)).getByRole('button', { name: 'More' }));
      await person().click(await view.findByRole('menuitem', { name: 'Move to' }));
      const sections = await view.findByRole('menu', { name: 'Move to' });
      expect(sections.textContent).toContain('Only you see where your items sit');
      fireEvent.click(within(sections).getByRole('menuitem', { name: /Do later/ }));
      await settle();
      expect(sent.placedMany).toEqual([[{ itemId: id(1), section: 'later' }]]);
      view.unmount();
    } finally {
      room.restore();
    }
  });

  test('a move of more than a hundred goes in requests of a hundred at most; one refused is said with how many moved', async () => {
    const many = Array.from({ length: 120 }, (_, at) =>
      record(100 + at, { title: `Bulk ${String(at)}`, number: 100 + at }),
    );
    let calls = 0;
    const { view, sent } = await visit({
      items: many,
      placements: Object.fromEntries(many.map((each) => [each.id, null])),
      over: {
        placeMyWorkItems: (_workspace, { placements }) => {
          calls += 1;
          sent.placedMany.push(placements);
          if (calls === 2) return Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone'));
          return Promise.resolve({
            placements: placements.map((each) => ({
              itemId: each.itemId,
              placement: { section: 'today', rank: 'V', updatedAt: WHEN },
            })),
          });
        },
      },
    });
    act(() => {
      rowOf(view, 'Bulk 0').focus();
    });
    fireEvent.keyDown(rowOf(view, 'Bulk 0'), { key: 'a', ctrlKey: true });
    await settle();
    expect(within(bar(view)).getByRole('status').textContent).toBe('120 selected');
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitem', { name: /Do today/ }),
    );
    await settle();
    expect(sent.placedMany.map((each) => each.length)).toEqual([100, 20]);
    expect(
      await view.findByText('Moved 100 of 120 to Do today, 20 could not be changed'),
    ).toBeDefined();
    expect(within(bar(view)).getByRole('status').textContent).toBe('20 selected');
    view.unmount();
  });

  test('while a change runs the bar’s actions wait, and a row chosen meanwhile stays chosen after it', async () => {
    let release: () => void = () => undefined;
    const { view, sent } = await visit({
      over: {
        updateWorkItem: (_workspace, itemId, request) => {
          sent.updated.push({ itemId, request });
          return new Promise((resolve) => {
            release = (): void => {
              resolve({
                ...must(ITEMS.find((each) => each.id === itemId)),
                statusId: DONE,
                state: 'done',
                previousUpdatedBy: null,
              } satisfies ChangedWorkItem);
            };
          });
        },
      },
    });
    await choose(view, 'release notes');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(
      within(bar(view)).getByRole('button', { name: 'Mark done' }).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await choose(view, 'Sözleşme');
    act(() => {
      release();
    });
    await settle();
    await settle();
    expect(sent.updated).toHaveLength(1);
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    expect(within(rowOf(view, 'Sözleşme')).getByRole('checkbox').getAttribute('aria-checked')).toBe(
      'true',
    );
    view.unmount();
  });

  test('a finish is not sent for an item whose project is not read yet: it is said, and kept for Retry', async () => {
    const other = id(701);
    let extra = false;
    const { view, sent } = await visit({
      over: {
        // A project the screen has not read yet, as one an item was just made in.
        project: (_workspace, projectId) =>
          projectId === other ? new Promise(() => undefined) : Promise.resolve(PROJECT),
        myWork: () =>
          Promise.resolve({
            data: extra
              ? [...ITEMS, record(5, { projectId: other, title: 'Yeni projenin işi' })]
              : [...ITEMS],
            nextCursor: null,
            placements: { ...PLACEMENTS, [id(5)]: null },
          }),
      },
    });
    extra = true;
    // Any write reads the list again: the new item arrives, its project still on its way.
    await choose(view, 'Kişisel not');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    await clearToasts();
    await choose(view, 'Yeni projenin işi');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    expect(sent.updated.map((each) => each.itemId)).toEqual([id(4)]);
    const said = await toastOf(view, 'Nothing was changed');
    expect(said.textContent).toContain('(its project is still loading)');
    expect(bar(view).textContent).toContain('1 could not be changed');
    view.unmount();
  });

  test('a finish refused because the item waits on an open one says so, and the item stays chosen', async () => {
    const { view } = await visit({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'BLOCKED_BY_OPEN_ITEM', 'Blocked')),
      },
    });
    await choose(view, 'release notes');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    const said = await toastOf(view, 'Nothing was changed');
    expect(said.textContent).toContain('IZM-2 (blocked by an open item)');
    expect(bar(view).textContent).toContain('1 could not be changed');
    view.unmount();
  });

  test('an Undo the server refuses for some is said: how many went back, and which did not', async () => {
    let refuseBack = false;
    const { view, sent } = await visit({
      over: {
        updateWorkItem: (_workspace, itemId, request) => {
          sent.updated.push({ itemId, request });
          if (refuseBack && itemId === id(3))
            return Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed'));
          return Promise.resolve({
            ...must(ITEMS.find((each) => each.id === itemId)),
            statusId: DONE,
            state: 'done',
            previousUpdatedBy: null,
          } satisfies ChangedWorkItem);
        },
      },
    });
    await choose(view, 'release notes', 'Taşıma');
    fireEvent.click(within(bar(view)).getByRole('button', { name: 'Mark done' }));
    await settle();
    refuseBack = true;
    fireEvent.click(
      within(await toastOf(view, 'Marked 2 items done')).getByRole('button', { name: 'Undo' }),
    );
    await settle();
    const said = await toastOf(view, 'Undone: Marked 1 item done');
    expect(said.textContent).toContain('Not put back: IZM-3');
    view.unmount();
  });

  test('a change every chosen item has already, or that none could take, is said as such', async () => {
    const { view } = await visit({
      over: {
        placeMyWorkItems: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone')),
        updateWorkItem: () => Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'Changed')),
      },
    });
    await choose(view, 'release notes', 'Taşıma');
    // Both sit in Do today already.
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitem', { name: /Do today/ }),
    );
    await settle();
    expect(
      await view.findByText('Nothing to change: the chosen items have that already'),
    ).toBeDefined();
    await clearToasts();
    // Nothing done lets the rows go, as a change does: they are chosen again for the next.
    await choose(view, 'release notes', 'Taşıma');
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitem', { name: /Do later/ }),
    );
    await settle();
    const none = await toastOf(view, 'Nothing was changed');
    expect(none.textContent).toContain(
      'Not changed: IZM-2 and IZM-3 (This is no longer available. It may have been removed, or you may have lost access)',
    );
    expect(bar(view).textContent).toContain('2 could not be changed');
    view.unmount();
  });

  test('No date takes the date off the chosen items; one without a date already is not sent', async () => {
    const { view, sent } = await visit();
    await choose(view, 'release notes', 'Kişisel not');
    within(bar(view)).getByRole('button', { name: 'Due date' }).focus();
    await person().keyboard('{Enter}');
    const picker = await view.findByRole('dialog', { name: 'Due date' });
    within(picker).getByRole('button', { name: 'No date' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expect(sent.updated).toEqual([
      { itemId: id(2), request: { dueOn: null, expectedUpdatedAt: WHEN } },
    ]);
    expect(await view.findByText('Due date taken off 1 item')).toBeDefined();
    view.unmount();
  });

  test('an Undo of a move the server refuses is said', async () => {
    let calls = 0;
    const { view, sent } = await visit({
      over: {
        // The server's list once the first move landed: IZM-1 in Do later.
        myWork: () =>
          Promise.resolve({
            data: [...ITEMS],
            nextCursor: null,
            placements: { ...PLACEMENTS, [id(1)]: calls === 0 ? null : placed('later', 'z') },
          }),
        placeMyWorkItems: (_workspace, { placements }) => {
          calls += 1;
          sent.placedMany.push(placements);
          if (calls === 2) return Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone'));
          return Promise.resolve({
            placements: placements.map((each) => ({
              itemId: each.itemId,
              placement: placed('later', 'z'),
            })),
          });
        },
      },
    });
    await choose(view, 'Sözleşme');
    fireEvent.pointerDown(within(bar(view)).getByRole('button', { name: 'Move to' }), {
      button: 0,
    });
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitem', { name: /Do later/ }),
    );
    await settle();
    fireEvent.click(
      within(await toastOf(view, 'Moved 1 item to Do later')).getByRole('button', {
        name: 'Undo',
      }),
    );
    await settle();
    const said = await toastOf(view, 'Nothing was put back');
    expect(said.textContent).toContain('Not put back: IZM-1');
    view.unmount();
  });

  test('Ctrl or ⌘ A on a row chooses the rows of its section shown, not those a search hides', async () => {
    const { view } = await visit({
      items: [...ITEMS, record(6, { title: 'Another today', dueOn: null })],
      placements: { ...PLACEMENTS, [id(6)]: placed('today', 'z') },
    });
    const search = within(main(view)).getByRole('searchbox', { name: 'Search my items' });
    await person().type(search, 'e');
    await settle();
    const row = rowOf(view, 'release notes');
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: 'a', metaKey: true });
    await settle();
    // Do today's rows matching "e": the release notes and Another today; Taşıma firmasına… matches too.
    const today = sectionTitles(view).filter((each) => each.startsWith('today')).length;
    expect(within(bar(view)).getByRole('status').textContent).toBe(`${String(today)} selected`);
    await person().type(search, 'lease');
    await settle();
    // A row searched away is let go from what the bar acts on.
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    view.unmount();
  });

  test('Space chooses the focused row, Shift+↓ grows a range across a section’s edge, Shift with a box chooses from the last one, Escape on a row lets go', async () => {
    const { view } = await visit();
    const first = rowOf(view, 'Sözleşme');
    act(() => {
      first.focus();
    });
    fireEvent.keyDown(first, { key: ' ' });
    await settle();
    expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
    fireEvent.keyDown(first, { key: 'ArrowDown', shiftKey: true });
    await settle();
    expect(within(bar(view)).getByRole('status').textContent).toBe('2 selected');
    expectFocusOn(rowOf(view, 'release notes'));
    fireEvent.click(within(rowOf(view, 'Kişisel not')).getByRole('checkbox'), { shiftKey: true });
    await settle();
    expect(main(view).querySelector('[data-selection-bar] [role="status"]')?.textContent).toBe(
      '4 selected',
    );
    fireEvent.keyDown(rowOf(view, 'release notes'), { key: 'Escape' });
    await settle();
    expect(noBar(view)).toBe(true);
    view.unmount();
  });

  test('a guest chooses their rows to place them: the bar has Move to and Clear, no Mark done or Due date', async () => {
    const { view, sent } = await visit({ guest: true });
    await choose(view, 'Sözleşme');
    const shown = bar(view);
    expect(within(shown).queryByRole('button', { name: 'Mark done' })).toBeNull();
    expect(within(shown).queryByRole('button', { name: 'Due date' })).toBeNull();
    fireEvent.pointerDown(within(shown).getByRole('button', { name: 'Move to' }), { button: 0 });
    fireEvent.click(
      within(await view.findByRole('menu')).getByRole('menuitem', { name: /Do today/ }),
    );
    await settle();
    expect(sent.placedMany).toEqual([[{ itemId: id(1), section: 'today' }]]);
    expect(sent.updated).toEqual([]);
    view.unmount();
  });

  test('Escape on a row’s box lets the chosen rows go, the focus back on its row', async () => {
    const { view } = await visit();
    await choose(view, 'Sözleşme');
    const box = within(rowOf(view, 'Sözleşme')).getByRole('checkbox');
    fireEvent.keyDown(box, { key: 'Escape' });
    await settle();
    expect(noBar(view)).toBe(true);
    expectFocusOn(rowOf(view, 'Sözleşme'));
    view.unmount();
  });

  test('on a phone a held row is chosen without its sheet; a short press opens it (D-415)', async () => {
    await onPhone(async () => {
      const { view } = await visit();
      await holdRow(rowOf(view, 'Sözleşme'), LONG_PRESS_MS - 100);
      expect(noBar(view)).toBe(true);
      fireEvent.keyDown(await view.findByRole('dialog', { name: 'IZM-1' }), { key: 'Escape' });
      await settle();
      await holdRow(rowOf(view, 'release notes'), LONG_PRESS_MS);
      expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
      expect(view.queryByRole('dialog')).toBeNull();
      view.unmount();
    });
  });

  test('on a phone a row’s sheet chooses it; with a row chosen a tap chooses another, and the bar is a sheet of 44s', async () => {
    await onPhone(async () => {
      const { view } = await visit();
      fireEvent.click(rowOf(view, 'Sözleşme'));
      const sheet = await view.findByRole('dialog', { name: 'IZM-1' });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Select' }));
      await settle();
      expect(within(bar(view)).getByRole('status').textContent).toBe('1 selected');
      fireEvent.click(rowOf(view, 'release notes'));
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(within(bar(view)).getByRole('status').textContent).toBe('2 selected');
      for (const button of within(bar(view)).getAllByRole('button'))
        expect(button.className, button.textContent).toMatch(/max-phone:(h|size)-touch/);
      // The due picker's field, its quick choices, its month's buttons and its days are a finger's 44 too.
      fireEvent.click(within(bar(view)).getByRole('button', { name: 'Due date' }));
      const picker = await view.findByRole('dialog', { name: 'Due date' });
      expect(must(picker.querySelector('input')).className).toContain('max-narrow:h-touch');
      for (const button of within(picker).getAllByRole('button'))
        expect(button.className, button.textContent).toMatch(/max-narrow:(h|size)-touch/);
      view.unmount();
    });
  });
});

/** A done record, finished `daysAgo` days before today at noon UTC (the fixtures' workspace reads its days in UTC). */
const finished = (n: number, daysAgo: number, over: Partial<WorkItem> = {}): WorkItem =>
  record(n, {
    title: `Finished ${String(n)}`,
    state: 'done',
    statusId: DONE,
    completedAt: `${addDays(TODAY, -daysAgo)}T12:00:00.000Z`,
    ...over,
  });

const doneTitles = (view: Awaited<ReturnType<typeof visit>>['view']): string[] =>
  [...main(view).querySelectorAll<HTMLElement>('[data-line="done"]')].map(
    (row) => row.querySelector('[title]')?.getAttribute('title') ?? '',
  );

describe('Done lately (D-413)', () => {
  test('reads the work finished since the start of the day six days ago, and draws it newest first under the sections', async () => {
    const { view, sent } = await visit({
      items: [
        ...ITEMS,
        finished(20, 3),
        finished(21, 0),
        finished(22, 6, { projectId: null, number: null, statusId: null }),
      ],
    });
    expect(sent.asked).toContainEqual({
      state: 'done',
      completed_from: `${addDays(TODAY, -6)}T00:00:00.000Z`,
      limit: 100,
    });
    const head = must(main(view).querySelector<HTMLElement>('[data-line="done-head"]'));
    expect(head.querySelector('[data-group-pill]')?.textContent).toBe(
      'Done lately3, 3 items finished',
    );
    expect(head.textContent).toContain('Finished in the last 7 days, newest first');
    expect(doneTitles(view)).toEqual(['Finished 21', 'Finished 20', 'Finished 22']);
    const rows = [...main(view).querySelectorAll<HTMLElement>('[data-line="done"]')];
    expect(rows[0]?.textContent).toContain('IZM-21');
    expect(rows[0]?.textContent).toContain('Done today');
    expect(rows[1]?.textContent).toMatch(/Done \w/);
    // In no project: the status is Done and the project No project.
    expect(rows[2]?.textContent).toContain('No project');
    // After Do later, never among the sections' rows.
    const all = [...main(view).querySelectorAll<HTMLElement>('[data-line]')];
    expect(all.indexOf(head)).toBeGreaterThan(
      all.findIndex(
        (line) => line.dataset['section'] === 'later' && line.dataset['line'] === 'head',
      ),
    );
    expect(sectionTitles(view)).not.toContain('Finished 21');
    view.unmount();
  });

  test('a drag let go over Done lately is past the last line: it lands at the end of Do later (D-413)', async () => {
    const { view, sent } = await visit({ items: [...ITEMS, finished(20, 1)] });
    const { lines, restore } = layOut(view);
    try {
      const done = must(lines().find((line) => line.dataset['line'] === 'done'));
      const over = lines().indexOf(done) * 48 + 24;
      fireEvent.pointerDown(rowOf(view, 'Sözleşme'), {
        button: 0,
        pointerType: 'mouse',
        clientX: 300,
        clientY: 70,
      });
      fireEvent.pointerMove(window, { clientX: 320, clientY: 90 });
      fireEvent.pointerMove(window, { clientX: 320, clientY: over });
      await settle();
      expect(must(document.querySelector<HTMLElement>('[data-lifted]')).textContent).toContain(
        'Do later',
      );
      fireEvent.pointerUp(window, { clientX: 320, clientY: over });
      await settle();
      expect(sent.placed).toEqual([{ itemId: id(1), request: { section: 'later', after: id(4) } }]);
    } finally {
      restore();
    }
    view.unmount();
  });

  test("the seven days are the workspace's: in Istanbul they start at its midnight, 21:00 UTC the day before", async () => {
    const zone = 'Europe/Istanbul';
    const daysBefore = dayInZone(zone, new Date().toISOString());
    const { view, sent } = await visit({ zone, items: [...ITEMS, finished(20, 1)] });
    const daysAfter = dayInZone(zone, new Date().toISOString());
    // Istanbul keeps UTC+3 the year round: its day starts at 21:00 UTC on the day before.
    const starts = [daysBefore, daysAfter].map((today) => `${addDays(today, -7)}T21:00:00.000Z`);
    const from = sent.asked.find((query) => query.state === 'done')?.completed_from;
    expect(starts).toContain(must(from));
    view.unmount();
  });

  test('a finished row opens its item, by a click or Enter, and takes no move, choice or Alt+arrow', async () => {
    const { view, sent } = await visit({ items: [...ITEMS, finished(20, 1)] });
    const row = must(main(view).querySelector<HTMLElement>('[data-line="done"]'));
    expect(row.querySelector('[role="checkbox"]')).toBeNull();
    expect(row.querySelector('[data-blocked-tip]')).toBeNull();
    const alt = fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true });
    expect(alt).toBe(false);
    fireEvent.keyDown(row, { key: 'm' });
    fireEvent.keyDown(row, { key: ' ' });
    await settle();
    expect(sent.placed).toEqual([]);
    expect(sent.unplaced).toEqual([]);
    expect(view.queryByRole('menu')).toBeNull();
    // Every row chosen is every open row: the record is not one.
    fireEvent.click(within(main(view)).getByRole('checkbox', { name: 'Select every item shown' }));
    await settle();
    expect(row.getAttribute('aria-selected')).toBeNull();
    expect(main(view).querySelector('[data-selection-bar] [role="status"]')?.textContent).toBe(
      '4 selected',
    );
    fireEvent.keyDown(row, { key: 'Enter' });
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`/projects/p/${PROJECT_ID}?item=${id(20)}`);
    view.unmount();
  });

  test('a click on a finished row of no project opens it in No project', async () => {
    const { view } = await visit({
      items: [...ITEMS, finished(22, 1, { projectId: null, number: null, statusId: null })],
    });
    fireEvent.click(must(main(view).querySelector<HTMLElement>('[data-line="done"]')));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`item=${id(22)}`);
    view.unmount();
  });

  test('ten rows at most, the newest; how many more is said', async () => {
    const many = Array.from({ length: 12 }, (_, at) =>
      finished(100 + at, 0, { completedAt: `${TODAY}T${String(at).padStart(2, '0')}:00:00.000Z` }),
    );
    const { view } = await visit({ items: [...ITEMS, ...many] });
    expect(doneTitles(view)).toHaveLength(10);
    expect(doneTitles(view)[0]).toBe('Finished 111');
    expect(main(view).querySelector('[data-line="done-note"]')?.textContent).toBe(
      'Showing the newest 10 of 12',
    );
    view.unmount();
  });

  test('nothing finished lately says so; the search narrows it like the sections', async () => {
    const empty = await visit();
    expect(main(empty.view).querySelector('[data-line="done-note"]')?.textContent).toBe(
      'Nothing finished in the last 7 days',
    );
    empty.view.unmount();
    const { view } = await visit({ items: [...ITEMS, finished(20, 1), finished(21, 2)] });
    await person().type(
      within(main(view)).getByRole('searchbox', { name: 'Search my items' }),
      'izm-21',
    );
    await settle();
    expect(doneTitles(view)).toEqual(['Finished 21']);
    await person().type(
      within(main(view)).getByRole('searchbox', { name: 'Search my items' }),
      'zzz',
    );
    await settle();
    expect(main(view).querySelector('[data-line="done-note"]')?.textContent).toBe(
      'No item here matches “izm-21zzz”',
    );
    view.unmount();
  });

  test('its read loading or failed is said on its own line, with Retry, while the open work is drawn', async () => {
    let fail = true;
    let hold: (() => void) | null = null;
    const { view } = await visit({
      over: {
        myWork: (_workspace, query) => {
          if (query.state !== 'done')
            return Promise.resolve({
              data: [...ITEMS],
              nextCursor: null,
              placements: { ...PLACEMENTS },
            });
          if (fail) return Promise.reject(new ApiError(500, 'INTERNAL', 'down'));
          return new Promise((resolve) => {
            hold = (): void => {
              resolve({ data: [finished(20, 1)], nextCursor: null, placements: {} });
            };
          });
        },
      },
    });
    await waitFor(() => {
      expect(main(view).querySelector('[data-line="done-note"]')?.textContent).toBe(
        'What you finished couldn’t load.Retry',
      );
    });
    expect(sectionTitles(view)).toHaveLength(4);
    fail = false;
    const note = must(main(view).querySelector<HTMLElement>('[data-line="done-note"]'));
    fireEvent.keyDown(note, { key: 'Enter' });
    await waitFor(() => {
      expect(main(view).querySelector('[data-line="done-note"]')?.getAttribute('aria-busy')).toBe(
        null,
      );
      expect(hold).not.toBeNull();
    });
    act(() => {
      hold?.();
    });
    await waitFor(() => {
      expect(doneTitles(view)).toEqual(['Finished 20']);
    });
    view.unmount();
  });

  test('a first read on its way says it is loading; Retry by its button', async () => {
    let calls = 0;
    const { view } = await visit({
      over: {
        myWork: (_workspace, query) => {
          if (query.state !== 'done')
            return Promise.resolve({
              data: [...ITEMS],
              nextCursor: null,
              placements: { ...PLACEMENTS },
            });
          calls += 1;
          return calls === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : new Promise(() => undefined);
        },
      },
    });
    const retry = await within(main(view)).findByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    await waitFor(() => {
      const note = must(main(view).querySelector<HTMLElement>('[data-line="done-note"]'));
      expect(note.textContent).toBe('Loading what you finished');
    });
    view.unmount();
  });

  test('folds from its chevron, Enter or the arrows, and opens again', async () => {
    const { view } = await visit({ items: [...ITEMS, finished(20, 1)] });
    fireEvent.click(within(main(view)).getByRole('button', { name: 'Collapse Done lately' }));
    await settle();
    expect(doneTitles(view)).toEqual([]);
    const head = (): HTMLElement =>
      must(main(view).querySelector<HTMLElement>('[data-line="done-head"]'));
    expect(head().dataset['collapsed']).toBe('true');
    fireEvent.keyDown(head(), { key: 'Enter' });
    await settle();
    expect(doneTitles(view)).toEqual(['Finished 20']);
    act(() => {
      head().focus();
    });
    fireEvent.keyDown(head(), { key: 'ArrowLeft' });
    await settle();
    expect(doneTitles(view)).toEqual([]);
    fireEvent.keyDown(head(), { key: 'ArrowRight' });
    await settle();
    expect(doneTitles(view)).toEqual(['Finished 20']);
    view.unmount();
  });

  test('an item marked done from its row is read into Done lately', async () => {
    const { view } = await visit();
    fireEvent.click(
      within(rowOf(view, 'release notes')).getByRole('button', { name: 'Mark done' }),
    );
    await waitFor(() => {
      expect(doneTitles(view)).toEqual(['Write the release notes']);
    });
    view.unmount();
  });

  test('with nothing open, what was finished lately is under “No open items”, each row opening its item', async () => {
    const { view } = await visit({
      items: [finished(20, 2, { dueOn: addDays(TODAY, -3), priority: 'high' }), finished(21, 0)],
      hadWork: true,
    });
    expect(main(view).textContent).toContain('No open items');
    const block = within(main(view)).getByRole('region', { name: 'Done lately' });
    // No header names Due or Priority here, so neither is drawn: no day, no mark, no dash.
    expect(block.textContent.replaceAll(PROJECT.name, '')).not.toContain('—');
    expect(block.textContent).not.toContain('High');
    const buttons = within(block).getAllByRole('button');
    expect(buttons.map((each) => each.textContent.includes('Finished 21'))).toEqual([true, false]);
    fireEvent.click(must(buttons[1]));
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`/projects/p/${PROJECT_ID}?item=${id(20)}`);
    view.unmount();
  });

  test('with nothing open, a failed read of what was finished is said under the state, with Retry', async () => {
    let calls = 0;
    const { view } = await visit({
      hadWork: true,
      items: [],
      over: {
        myWork: (_workspace, query) => {
          if (query.state !== 'done')
            return Promise.resolve({
              data: query.limit === 1 ? [finished(20, 1)] : [],
              nextCursor: null,
              placements: {},
            });
          calls += 1;
          return calls === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : Promise.resolve({ data: [finished(20, 1)], nextCursor: null, placements: {} });
        },
      },
    });
    const block = await within(main(view)).findByRole('region', { name: 'Done lately' });
    expect(block.textContent).toContain('What you finished couldn’t load.');
    // Reached by Tab: no row of a list takes the focus for it here.
    const retry = within(block).getByRole('button', { name: 'Retry' });
    expect(retry.hasAttribute('tabindex')).toBe(false);
    await person().click(retry);
    await waitFor(() => {
      expect(within(block).getAllByRole('button')[0]?.textContent).toContain('Finished 20');
    });
    view.unmount();
  });

  test('across midnight, what was finished stays on the list while the new day’s seven days are read (D-422)', async () => {
    // The screen's chunk is read first: loading it is the disk's time, which the page's clock below does not run.
    await import('./my-work-screen');
    // The page's own time, run forward from just before midnight: its timers, its `Date`, and what React queued on them.
    jest.useFakeTimers({ now: new Date(`${TODAY}T23:59:55.000Z`) });
    const run = async (ms: number): Promise<void> => {
      for (let turn = 0; turn < 8; turn++)
        await act(async () => {
          jest.advanceTimersByTime(turn === 0 ? ms : 0);
          await Promise.resolve();
        });
    };
    try {
      // The new day's seven days are held, so what the list draws while it waits for them is what is checked.
      const newWindow = `${addDays(TODAY, -5)}T00:00:00.000Z`;
      const asked: string[] = [];
      const done = [finished(20, 1)];
      const session = aSession();
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/projects/mine',
        api: aSignedInApi({
          me: () => Promise.resolve({ ...session, modules: ['chat', 'projects'] }),
          project: () => Promise.resolve(PROJECT),
          projects: () => Promise.resolve({ data: [], nextCursor: null }),
          projectOverview: () =>
            Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: ITEMS.length }),
          myWork: (_workspace, query) => {
            if (query.state !== 'done')
              return Promise.resolve({
                data: [...ITEMS],
                nextCursor: null,
                placements: PLACEMENTS,
                blocked: {},
              });
            asked.push(query.completed_from ?? '');
            return query.completed_from === newWindow
              ? new Promise<MyWorkPage>(() => undefined)
              : Promise.resolve({ data: done, nextCursor: null, placements: {}, blocked: {} });
          },
        }),
      });
      await run(0);
      const row = must(main(view).querySelector<HTMLElement>('[data-line="done"]'));
      await run(10_000);
      // The day did turn: the list asked for the new seven days.
      expect(asked).toContain(newWindow);
      expect(row.isConnected).toBe(true);
      expect(doneTitles(view)).toEqual(['Finished 20']);
    } finally {
      jest.useRealTimers();
    }
  });

  test('with nothing open and nothing finished lately, only the state', async () => {
    const { view } = await visit({ items: [], hadWork: true });
    expect(main(view).textContent).toContain('No open items');
    expect(within(main(view)).queryByRole('region', { name: 'Done lately' })).toBeNull();
    view.unmount();
  });

  test('in Turkish', async () => {
    const { view } = await visit({ items: [...ITEMS, finished(20, 0)], locale: 'tr' });
    const head = must(main(view).querySelector<HTMLElement>('[data-line="done-head"]'));
    expect(head.querySelector('[data-group-pill]')?.textContent).toBe('Son bitenler1, 1 iş bitti');
    expect(main(view).querySelector('[data-line="done"]')?.textContent).toContain('Bugün bitti');
    view.unmount();
  });
});

describe('Blocked (D-413)', () => {
  const by = (count: number): BlockedBy => ({
    count,
    first: { id: id(900), key: 'TED-9', title: 'Tedarikçi onayı' },
  });

  test('a blocked row carries the List’s chip, its lock and word, and one sentence naming the first blocker', async () => {
    const { view } = await visit({ blocked: { [id(1)]: by(1), [id(2)]: by(3) } });
    const one = rowOf(view, 'Sözleşme');
    const chip = must(one.querySelector<HTMLElement>('[data-chip="blocked"]'));
    expect(chip.textContent).toBe('Blocked');
    expect(chip.querySelector('svg')).not.toBeNull();
    expect(chip.getAttribute('aria-hidden')).toBe('true');
    expect(one.textContent).toContain('Blocked by TED-9 Tedarikçi onayı');
    const three = rowOf(view, 'release notes');
    expect(three.querySelector('[data-chip="blocked"]')?.textContent).toBe('Blocked3');
    expect(three.textContent).toContain('TED-9 Tedarikçi onayı');
    expect(rowOf(view, 'Taşıma').querySelector('[data-chip="blocked"]')).toBeNull();
    view.unmount();
  });

  test('the pointer resting on a chip shows the one tooltip: what it waits on, and how many more', async () => {
    const { view } = await visit({ blocked: { [id(2)]: by(3) } });
    const chip = must(
      rowOf(view, 'release notes').querySelector<HTMLElement>('[data-chip="blocked"]'),
    );
    fireEvent.pointerOver(chip, { pointerType: 'mouse' });
    const tip = await waitFor(() =>
      must(document.querySelector<HTMLElement>('[data-blocked-tooltip]')),
    );
    expect(tip.textContent).toBe('Waiting onTED-9 Tedarikçi onayıand 2 more');
    view.unmount();
  });

  test('a blocker with no key is named by its title; the screen passes axe with both new parts', async () => {
    const { view } = await visit({
      items: [...ITEMS, finished(20, 1)],
      blocked: { [id(1)]: { count: 1, first: { id: id(901), key: null, title: 'Kişisel iş' } } },
    });
    expect(rowOf(view, 'Sözleşme').textContent).toContain('Blocked by Kişisel iş');
    await expectNoAxeViolations(main(view));
    view.unmount();
  });

  test('on a phone the chip is the second line’s first', async () => {
    await onPhone(async () => {
      const { view } = await visit({ blocked: { [id(1)]: by(1) } });
      const chips = rowOf(view, 'Sözleşme').querySelectorAll('[data-chip="blocked"]');
      expect(chips).toHaveLength(2);
      expect(chips[0]?.className).toContain('max-phone:hidden');
      expect(chips[1]?.parentElement?.className).toContain('max-phone:flex');
      view.unmount();
    });
  });
});

describe('My work’s context menu (D-417)', () => {
  const entriesOf = (menu: HTMLElement): string[] =>
    [...menu.querySelectorAll('[role^="menuitem"]')].map(spokenWords);

  const withClipboard = (): string[] => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string): Promise<void> => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
    return copied;
  };

  test('a right click opens the row’s menu: Open, Mark done, Copy ID, Copy link, Remind me, Move to; each acts on the item', async () => {
    const copied = withClipboard();
    const { view, sent } = await visit({
      over: {
        workItem: (_workspace, itemId) =>
          Promise.resolve(must(ITEMS.find((each) => each.id === itemId))),
      },
    });
    expect(
      fireEvent.contextMenu(rowOf(view, 'release notes'), { clientX: 200, clientY: 100 }),
    ).toBe(false);
    const menu = await view.findByRole('menu', { name: 'More for IZM-2' });
    expect(entriesOf(menu)).toEqual(['Open', 'Mark done', 'Copy', 'Remind me…', 'Move to']);
    fireEvent.click(within(await openCopies(menu)).getByRole('menuitem', { name: 'Copy ID' }));
    await settle();
    expect(copied).toEqual(['IZM-2']);
    for (const [entry, words] of [
      ['Copy branch name', 'izm-2-write-the-release-notes'],
      ['Copy as Markdown', '# IZM-2 Write the release notes'],
    ] as const) {
      fireEvent.contextMenu(rowOf(view, 'release notes'), { clientX: 200, clientY: 100 });
      fireEvent.click(
        within(
          await openCopies(await view.findByRole('menu', { name: 'More for IZM-2' })),
        ).getByRole('menuitem', {
          name: entry,
        }),
      );
      await settle();
      expect(copied.at(-1)).toStartWith(words);
    }

    fireEvent.contextMenu(rowOf(view, 'release notes'), { clientX: 200, clientY: 100 });
    fireEvent.click(
      within(await openCopies(await view.findByRole('menu', { name: 'More for IZM-2' }))).getByRole(
        'menuitem',
        {
          name: 'Copy link',
        },
      ),
    );
    await settle();
    expect(copied.at(-1)).toContain(`item=${id(2)}`);

    fireEvent.contextMenu(rowOf(view, 'release notes'), { clientX: 200, clientY: 100 });
    fireEvent.click(
      within(await view.findByRole('menu', { name: 'More for IZM-2' })).getByRole('menuitem', {
        name: 'Mark done',
      }),
    );
    await settle();
    expect(sent.updated.at(-1)).toMatchObject({ itemId: id(2), request: { status: DONE } });
    view.unmount();
  });

  test('Open goes to the item; Escape gives the focus back to the row', async () => {
    const { view } = await visit();
    fireEvent.contextMenu(rowOf(view, 'Taşıma'), { clientX: 200, clientY: 100 });
    fireEvent.keyDown(await view.findByRole('menu', { name: 'More for IZM-3' }), {
      key: 'Escape',
    });
    await settle();
    expectFocusOn(rowOf(view, 'Taşıma'));
    fireEvent.contextMenu(rowOf(view, 'Taşıma'), { clientX: 200, clientY: 100 });
    fireEvent.click(
      within(await view.findByRole('menu', { name: 'More for IZM-3' })).getByRole('menuitem', {
        name: 'Open',
      }),
    );
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(id(3));
    view.unmount();
  });

  test('an item in no project has no ID to copy; a guest places and reads but changes nothing', async () => {
    const { view } = await visit();
    fireEvent.contextMenu(rowOf(view, 'Kişisel not'), { clientX: 200, clientY: 100 });
    expect(entriesOf(await view.findByRole('menu', { name: 'More for “Kişisel not”' }))).toEqual([
      'Open',
      'Mark done',
      'Copy link',
      'Copy as Markdown',
      'Remind me…',
      'Move to',
    ]);
    view.unmount();
    const guest = await visit({ guest: true });
    fireEvent.contextMenu(rowOf(guest.view, 'Sözleşme'), { clientX: 200, clientY: 100 });
    expect(entriesOf(await guest.view.findByRole('menu', { name: 'More for IZM-1' }))).toEqual([
      'Open',
      'Copy',
      'Remind me…',
      'Move to',
    ]);
    guest.view.unmount();
  });

  test('a row among several chosen acts on them all: Mark done goes in one request, the copies take every key', async () => {
    const copied = withClipboard();
    const { view, sent } = await visit();
    fireEvent.click(within(rowOf(view, 'Sözleşme')).getByRole('checkbox'));
    fireEvent.click(within(rowOf(view, 'Taşıma')).getByRole('checkbox'));
    await settle();
    fireEvent.contextMenu(rowOf(view, 'Taşıma'), { clientX: 200, clientY: 100 });
    const menu = await view.findByRole('menu', { name: 'Actions for 2 items' });
    expect(within(menu).getByText('2 selected')).toBeDefined();
    expect(entriesOf(menu)).toEqual(['Mark done', 'Copy IDs', 'Copy links']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy IDs' }));
    await settle();
    expect(copied).toEqual(['IZM-1\nIZM-3']);

    fireEvent.contextMenu(rowOf(view, 'Taşıma'), { clientX: 200, clientY: 100 });
    fireEvent.click(
      within(await view.findByRole('menu', { name: 'Actions for 2 items' })).getByRole('menuitem', {
        name: 'Mark done',
      }),
    );
    await waitFor(() => {
      expect(sent.updated.map((each) => each.itemId).toSorted()).toEqual([id(1), id(3)]);
    });
    expect(sent.manyRequests).toEqual([2]);
    view.unmount();
  });

  test('a row someone else deletes while its menu is open: the menu goes, the focus to the next row, said as removed (#1812)', async () => {
    const { view, elsewhere } = await visit();
    fireEvent.contextMenu(rowOf(view, 'release notes'), { clientX: 200, clientY: 100 });
    await view.findByRole('menu', { name: 'More for IZM-2' });
    await elsewhere((items) => items.filter((each) => each.id !== id(2)));
    expect(view.queryByRole('menu')).toBeNull();
    expectFocusOn(rowOf(view, 'Taşıma'));
    expect(main(view).textContent).toContain('That item was removed');
    view.unmount();
  });

  test('the last row, in focus, taken away by someone else is said by its key, the focus on the heading (#2992)', async () => {
    const { view, elsewhere } = await visit();
    await elsewhere((items) => items.filter((each) => each.id === id(2)));
    act(() => {
      rowOf(view, 'release notes').focus();
    });
    await elsewhere(() => []);
    expectFocusOn(view.getByRole('heading', { level: 1 }));
    await settle();
    const said = [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
      .map((line) => line.textContent)
      .join(' | ');
    expect(said.split('IZM-2 is no longer among your open items')).toHaveLength(2);
    view.unmount();
  });

  test('the row in focus, no menu open, taken away or finished by someone else is said by its key; one’s own finish says itself (#1861)', async () => {
    const { view, elsewhere } = await visit();
    const said = (words: string): number => main(view).textContent.split(words).length - 1;
    act(() => {
      rowOf(view, 'release notes').focus();
    });
    await elsewhere((items) => items.filter((each) => each.id !== id(2)));
    expectFocusOn(rowOf(view, 'Taşıma'));
    expect(said('IZM-2 is no longer among your open items')).toBe(1);
    await elsewhere((items) =>
      items.map((each) =>
        each.id === id(3) ? { ...each, state: 'done' as const, statusId: DONE } : each,
      ),
    );
    // Finished, it is under Done lately now: the words are true of that too.
    expect(said('IZM-3 is no longer among your open items')).toBe(1);
    expectFocusOn(rowOf(view, 'Kişisel not'));
    view.unmount();

    const own = await visit();
    act(() => {
      rowOf(own.view, 'release notes').focus();
    });
    fireEvent.click(
      within(rowOf(own.view, 'release notes')).getByRole('button', {
        name: /^Mark .*done/i,
        hidden: true,
      }),
    );
    await settle();
    expect(main(own.view).textContent).not.toContain('IZM-2 is no longer');
    own.view.unmount();
  });

  test('many changed at once by someone else are all as they are now: one finished is under Done lately, one given away is gone', async () => {
    const { view, elsewhere } = await visit();
    await elsewhere((items) =>
      items.flatMap((each) => {
        if (each.id === id(2)) return [{ ...each, state: 'done' as const, statusId: DONE }];
        if (each.id === id(3)) return [];
        if (each.id === id(1)) return [{ ...each, title: 'Sözleşme imzalandı', dueOn: null }];
        return [{ ...each, title: 'Ayşe’nin notu' }];
      }),
    );
    const [open, done] = main(view).textContent.split('Done lately');
    for (const now of ['Sözleşme imzalandı', 'Ayşe’nin notu']) expect(open).toContain(now);
    for (const gone of ['Write the release notes', 'Taşıma firmasına', 'Kişisel not'])
      expect(open).not.toContain(gone);
    expect(done).toContain('Write the release notes');
    view.unmount();
  });

  test('on a phone, a row’s sheet whose item someone else deletes goes, the focus to the next row (#1812)', async () => {
    await onPhone(async () => {
      const { view, elsewhere } = await visit();
      await person().click(
        within(rowOf(view, 'release notes')).getByRole('button', { name: 'More for IZM-2' }),
      );
      await view.findByRole('dialog', { name: 'IZM-2' });
      await elsewhere((items) => items.filter((each) => each.id !== id(2)));
      expect(view.queryByRole('dialog')).toBeNull();
      expectFocusOn(rowOf(view, 'Taşıma'));
      expect(main(view).textContent).toContain('That item was removed');
      view.unmount();
    });
  });
});

describe('what My work offers the palette (D-420)', () => {
  const ask = (from: Element | null, query = ''): readonly ActionGroup[] =>
    paletteGroups(publishedNow(), { from, query });
  const labels = (group: ActionGroup | undefined): string[] =>
    group?.actions.map((action) => action.label) ?? [];

  test('a row in focus offers its menu: Open, Mark done, Copy ID, Copy link, Remind me and Move to; nothing in focus, nothing', async () => {
    const { view } = await visit();
    expect(ask(null)).toEqual([]);
    const [group] = ask(rowOf(view, 'release notes'));
    expect(group?.heading).toBe('Actions for IZM-2');
    expect(labels(group)).toEqual([
      'Open',
      'Mark done',
      'Copy ID',
      'Copy link',
      'Copy branch name',
      'Copy as Markdown',
      'Remind me…',
      'Move to',
    ]);
    // An item in no project has no key: no Copy ID, and its title names it.
    const [own] = ask(rowOf(view, 'Kişisel not'));
    expect(own?.heading).toBe('Actions for “Kişisel not”');
    expect(labels(own)).not.toContain('Copy ID');
    view.unmount();
  });

  test('Move to goes on to the four sections under the menu’s note, its own checked, the others counted; a choice moves it', async () => {
    const { view, sent } = await visit();
    const step = ask(rowOf(view, 'release notes'))[0]?.steps['move-to-section'];
    expect(step?.subject).toBe('IZM-2');
    const choices = step?.items() ?? [];
    expect(choices.map((choice) => choice.label)).toEqual([
      'To plan',
      'Do today',
      'Do next week',
      'Do later',
    ]);
    expect(choices[0]?.section?.label).toBe('Only you see where your items sit');
    expect(choices[1]).toMatchObject({ checked: true });
    expect(choices[0]?.hint).toBe('1');
    await act(async () => {
      await choices[1]?.run();
    });
    expect(sent.placed).toEqual([]);
    await act(async () => {
      await choices[3]?.run();
    });
    await settle();
    expect(sent.placed.at(-1)).toMatchObject({ itemId: id(2), request: { section: 'later' } });
    // Move to's own run, M's menu, opens nothing here: its choices are the palette's second list.
    await act(async () => {
      ask(rowOf(view, 'Sözleşme'))[0]
        ?.actions.find((action) => action.id === 'move-to-section')
        ?.run();
      await Promise.resolve();
    });
    expect(view.queryByRole('menu')).toBeNull();
    view.unmount();
  });

  test('rows chosen offer what their menu does to them all, headed as the bar says; Mark done lets the done ones go', async () => {
    const { view, sent } = await visit();
    const first = rowOf(view, 'Sözleşme');
    act(() => {
      first.focus();
    });
    fireEvent.keyDown(first, { key: ' ' });
    fireEvent.keyDown(first, { key: 'ArrowDown', shiftKey: true });
    await settle();
    const [chosen] = ask(null);
    expect(chosen).toMatchObject({ heading: '2 selected', weight: 2 });
    expect(labels(chosen)).toEqual(['Mark done', 'Copy IDs', 'Copy links']);
    await act(async () => {
      chosen?.actions[0]?.run();
      await Promise.resolve();
    });
    await settle();
    expect(sent.updated.map((each) => each.itemId).toSorted()).toEqual([id(1), id(2)]);
    view.unmount();
  });

  test('a row named by its key offers Open with its title; a number alone names none here', async () => {
    const { view } = await visit();
    const [found] = ask(null, 'izm-3');
    expect(found).toMatchObject({ found: true, heading: 'Actions for IZM-3' });
    expect(found?.hints).toEqual({ open: 'Taşıma firmasına envanteri ilet' });
    expect(ask(null, '3')).toEqual([]);
    expect(ask(null, 'IZM-9')).toEqual([]);
    // Read as a project's screen reads a key: no leading zero, and only a-z raised (a dotless ı is no i, an İ no I).
    for (const query of ['IZM-03', 'ızm-3', 'İZM-3']) expect(ask(null, query)).toEqual([]);
    expect(ask(null, ' Izm-3 ')[0]?.found).toBe(true);
    view.unmount();
  });
});

describe('My work keeps its own grid while the List takes a head row (D-429)', () => {
  test('a grid with no head: rows count from 1, ↑ on the first row stays on it, Done lately and Blocked still drawn', async () => {
    const { view } = await visit({
      items: [...ITEMS, finished(20, 1)],
      blocked: {
        [id(1)]: { count: 1, first: { id: id(900), key: 'TED-9', title: 'Tedarikçi onayı' } },
      },
    });
    const grids = within(main(view)).getAllByRole('grid');
    expect(within(main(view)).queryByRole('treegrid')).toBeNull();
    for (const grid of grids) {
      expect(within(grid).queryAllByRole('columnheader')).toHaveLength(0);
      expect(within(grid).queryAllByRole('rowgroup')).toHaveLength(0);
      expect(grid.getAttribute('aria-multiselectable')).toBeNull();
    }
    const rows = [...main(view).querySelectorAll<HTMLElement>('[role="row"][aria-rowindex]')];
    const first = must(rows.find((row) => row.getAttribute('aria-rowindex') === '1'));
    act(() => {
      first.focus();
    });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expectFocusOn(first);
    expect(main(view).querySelector('[data-line="done-head"]')).not.toBeNull();
    expect(rowOf(view, 'Sözleşme').querySelector('[data-chip="blocked"]')).not.toBeNull();
    view.unmount();
  });
});
