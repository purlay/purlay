/**
 * A project's Calendar (design 2026-12-12, D-406): a month or a week of days, each item a chip on its due day or across the days
 * between its start and its due day, "+n more", the day's list, the keyboard, a chip dragged to another day with Undo, a quick
 * add on a day, the No dates tray, a guest's and a phone's way to read it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import type { ClientStorage } from '../../../data/browser-storage';
import { singleKeysKey } from '../../shortcuts/single-keys';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { WorkToaster } from '../parts/work-toast';
import CalendarView from './calendar-view';
import { calendarPrefsKey } from './calendar-prefs';
import type { ChangeEnd, ProjectViewProps, ProjectWork, WorkActions } from './project-views';
import { viewSlot } from './view-handle';
import { askedOf } from '../testing/asked-item';
installDom();

afterEach(() => {
  localStorage.clear();
  document.elementsFromPoint = (): Element[] => [];
});

const wait = async (ms: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await wait(0);
};

const id = (n: number): string => `0199155c-${(0x9000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
const STAGE_TYPE = id(900);
const TASK_TYPE = id(901);
const TODO = id(800);
const DOING = id(801);
const DONE = id(802);

const PROJECT: ProjectDetail = {
  id: id(700),
  name: 'Website relaunch',
  key: 'WEB',
  description: '',
  leadId: null,
  startsOn: null,
  dueOn: null,
  archivedAt: null,
  templateName: null,
  createdBy: null,
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
  types: [
    { id: STAGE_TYPE, name: 'Stage', position: 0, glyph: 'stage', contains: true },
    { id: TASK_TYPE, name: 'Task', position: 1, glyph: 'task', contains: false },
  ],
  statuses: [
    {
      id: TODO,
      name: 'To do',
      position: 0,
      category: 'open',
      tone: 'neutral',
      glyph: 'dashed',
      wipLimit: null,
      wipMode: 'soft',
    },
    {
      id: DOING,
      name: 'In progress',
      position: 1,
      category: 'open',
      tone: 'blue',
      glyph: 'half',
      wipLimit: null,
      wipMode: 'soft',
    },
    {
      id: DONE,
      name: 'Done',
      position: 2,
      category: 'done',
      tone: 'green',
      glyph: 'check',
      wipLimit: null,
      wipMode: 'soft',
    },
  ],
  itemCounts: { total: 8, open: 6, done: 2, finishedAt: null },
};

const anItem = (n: number, over: Partial<SnapshotItem>): SnapshotItem => ({
  id: id(n),
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: id(1),
  depth: 2,
  typeId: TASK_TYPE,
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: TODO,
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  ...over,
});

// Today is Saturday, December 12, 2026.
const ITEMS: readonly SnapshotItem[] = [
  anItem(1, { typeId: STAGE_TYPE, parentId: null, depth: 1, title: 'Design' }),
  anItem(2, {
    title: 'Wireframes for key pages',
    statusId: DOING,
    startsOn: '2026-12-07',
    dueOn: '2026-12-15',
    assigneeId: IDS.alice,
  }),
  anItem(3, { title: 'Home page', state: 'done', statusId: DONE, dueOn: '2026-12-08' }),
  anItem(4, { title: 'Design review', dueOn: '2026-12-18' }),
  anItem(5, { title: 'Copy for pricing', dueOn: '2026-12-16' }),
  anItem(6, { title: 'Accessibility pass', startsOn: '2026-12-14' }),
  anItem(7, { title: 'Late copy', dueOn: '2026-12-09' }),
  anItem(8, { title: 'Türkçe yerelleştirme' }),
  ...[9, 10, 11, 12].map((n) => anItem(n, { title: `Crowded ${String(n)}`, dueOn: '2026-12-22' })),
];

const JUST_THE_STAGE: readonly SnapshotItem[] = ITEMS.slice(0, 1);

interface Drawn {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly opened: string[];
  readonly changes: { readonly request: unknown; readonly shown: unknown }[];
  readonly ends: ((end: ChangeEnd) => void)[];
  readonly actions: WorkActions;
  readonly moved: string[];
}

const draw = async (
  over: Partial<ProjectWork> = {},
  api: Partial<Api> = {},
  viewId?: string,
  /** The page's storage, for what a person kept (single keys off, D-453). */
  storage?: ClientStorage,
  locale?: 'tr',
): Promise<Drawn> => {
  const opened: string[] = [];
  const moved: string[] = [];
  const changes: Drawn['changes'][number][] = [];
  const ends: ((end: ChangeEnd) => void)[] = [];
  const work: ProjectWork = {
    project: PROJECT,
    items: ITEMS,
    allItems: ITEMS,
    members: [
      { user: ALICE, role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
    ] as unknown as ProjectWork['members'],
    today: '2026-12-12',
    rights: { edit: true, containers: true },
    notes: new Map(),
    movingBack: new Set(),
    noProject: false,
    changes: {
      change: () => new Promise(() => undefined),
      changeMany: () => new Promise(() => undefined),
      write: () => new Promise(() => undefined),
    },
    blockedBy: new Map(),
    links: [],
    linkedItems: [],
    blocks: new Map(),
    labels: [],
    fields: [],
    ...over,
  };
  const actions: WorkActions = {
    open: (itemId) => {
      opened.push(itemId);
    },
    change: (_item, shown, request, then) => {
      changes.push({ request, shown });
      ends.push(then ?? ((): void => undefined));
    },
    movedBack: (itemId) => {
      moved.push(itemId);
    },
    noteRefused: () => undefined,
    dismissNote: () => undefined,
    keepNotes: () => undefined,
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    view: viewSlot(),
  };
  const props: ProjectViewProps = {
    work,
    view: {
      grouping: null,
      sort: [],
      openId: null,
      ...(viewId === undefined ? {} : { id: viewId }),
    },
    actions,
    items: work.items,
    label: PROJECT.name,
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <CalendarView {...props} />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi(api),
      ...(storage === undefined ? {} : { storage }),
      ...(locale === undefined ? {} : { locale }),
    },
  );
  await settle();
  return { view, opened, changes, ends, actions, moved };
};

const present = <T,>(found: T | null | undefined): T => {
  if (found === null || found === undefined) throw new Error('not drawn');
  return found;
};

type View = Drawn['view'];
const cell = (view: View, date: string): HTMLElement =>
  present(
    view.container.querySelector<HTMLElement>(
      `[data-calendar-day="${String(Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000))}"]`,
    ),
  );
/** A span cut by a week's edge is a chip in each week: every part of it, the first part first. */
const chips = (view: View, key: string): HTMLElement[] =>
  view.getAllByRole('button', { name: new RegExp(`^${key} `) });
const chip = (view: View, key: string): HTMLElement => present(chips(view, key)[0]);

/** The page's point-to-element lookup, which the DOM has none of: the pointer is over the cell of this date. */
const pointerOver = (view: View, date: string | null, over: Element[] = []): void => {
  document.elementsFromPoint = (): Element[] => (date === null ? [] : [...over, cell(view, date)]);
};

const drag = (
  from: HTMLElement,
  view: View,
  over: string | null,
  end: 'up' | 'escape' = 'up',
): void => {
  fireEvent.pointerDown(from, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
  pointerOver(view, over);
  fireEvent.pointerMove(document, { clientX: 60, clientY: 60, pointerId: 1 });
  if (end === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
  else fireEvent.pointerUp(document, { clientX: 60, clientY: 60, pointerId: 1 });
};

const asPhone = async <T,>(run: () => Promise<T>): Promise<T> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('width <'),
      media: query,
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    }),
  });
  try {
    return await run();
  } finally {
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

describe('the Calendar’s month', () => {
  test('names the month, its grid with the items in it, and each day by its date and how many items touch it', async () => {
    const drawn = await draw();
    expect(drawn.view.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    const grid = drawn.view.getByRole('grid', { name: /Calendar of Website relaunch, 10 items/ });
    expect(within(grid).getAllByRole('row').length).toBe(7);
    expect(within(grid).getAllByRole('gridcell').length).toBe(42);
    expect(cell(drawn.view, '2026-12-15').getAttribute('aria-label')).toBe(
      'Tue, Dec 15, 2026, 1 item',
    );
    expect(cell(drawn.view, '2026-12-17').getAttribute('aria-label')).toBe(
      'Thu, Dec 17, 2026, no items',
    );
    const today = cell(drawn.view, '2026-12-12');
    expect(today.getAttribute('aria-label')).toBe('Sat, Dec 12, 2026, today, 1 item');
    expect(today.getAttribute('aria-current')).toBe('date');
    drawn.view.unmount();
  });

  test.each([
    { locale: undefined, shown: 'Dec 1', said: 'Tue, Dec 1, 2026' },
    { locale: 'tr' as const, shown: '1 Ara', said: '1 Ara 2026' },
  ])(
    'names the month on its first day in the language’s own order ($shown), as the day’s name says it',
    async ({ locale, shown, said }) => {
      const drawn = await draw({}, {}, undefined, undefined, locale);
      const first = cell(drawn.view, '2026-12-01');
      expect(within(first).getByText(shown)).toBeTruthy();
      expect(first.getAttribute('aria-label')).toContain(said);
    },
  );

  test('draws a chip with its key and title, a span across its days and a due day alone on that day', async () => {
    const drawn = await draw();
    const wireframes = chip(drawn.view, 'WEB-2');
    expect(wireframes.getAttribute('aria-label')).toBe(
      'WEB-2 Wireframes for key pages, In progress, Dec 7 – Dec 15, 9 days',
    );
    expect(wireframes.textContent).toContain('WEB-2');
    expect(wireframes.textContent).toContain('Wireframes for key pages');
    // Its days start where the week's cell for Dec 7 is, or Dec 6 where the week starts on Sunday.
    expect(chip(drawn.view, 'WEB-4').getAttribute('aria-label')).toContain('due Dec 18');
    expect(chip(drawn.view, 'WEB-6').getAttribute('aria-label')).toContain(
      'starts Dec 14, no due date',
    );
    expect(chip(drawn.view, 'WEB-7').getAttribute('aria-label')).toContain(
      '1 day late'.replace('1 day', '3 days'),
    );
    // A container and an undated item are not on the grid.
    expect(drawn.view.queryByRole('button', { name: /^WEB-1 / })).toBeNull();
    expect(drawn.view.queryByRole('button', { name: /^WEB-8 / })).toBeNull();
    drawn.view.unmount();
  });

  test('Show spans off draws an item with both days on its due day, and the choice is kept for this person', async () => {
    const drawn = await draw();
    const spans = drawn.view.getByRole('button', { name: 'Show spans' });
    expect(spans.getAttribute('aria-pressed')).toBe('true');
    // On, the span is cut at the week's edge: more than one part, none of them on the due day's cell alone.
    expect(chips(drawn.view, 'WEB-2').length).toBeGreaterThan(1);
    fireEvent.click(spans);
    await settle();
    expect(spans.getAttribute('aria-pressed')).toBe('false');
    expect(chips(drawn.view, 'WEB-2').length).toBe(1);
    expect(cell(drawn.view, '2026-12-15').contains(chip(drawn.view, 'WEB-2'))).toBe(true);
    const kept = localStorage.getItem(calendarPrefsKey(IDS.me, PROJECT.id, 'calendar'));
    expect(JSON.parse(kept ?? '{}')).toMatchObject({ v: 1, spans: false, mode: 'month' });
    drawn.view.unmount();
  });

  test('keeps a day with more items than its week holds to “+n more”, which opens the day’s list', async () => {
    const drawn = await draw();
    const more = drawn.view.getByRole('button', { name: /more items? on Tue, Dec 22, 2026/ });
    expect(more.textContent).toMatch(/^\+\d+ more$/);
    fireEvent.click(more);
    await settle();
    const list = drawn.view.getByRole('dialog', { name: 'Items on Tue, Dec 22, 2026' });
    expect(within(list).getAllByRole('button', { name: /Crowded/ }).length).toBe(4);
    const crowded = within(list).getAllByRole('button', { name: /Crowded 9/ });
    fireEvent.click(present(crowded[0]));
    expect(drawn.opened).toEqual([id(9)]);
    drawn.view.unmount();
  });

  test('moves by months with its arrows and PageDown, and Today comes back to the month of today', async () => {
    const drawn = await draw();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Next month' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
    // Nothing is dated there: the state says so, in words, for the month.
    expect(drawn.view.getByText('Nothing is dated in January 2027')).toBeTruthy();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Previous month' }));
    await settle();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Previous month' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Today' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    drawn.view.unmount();
  });
});

describe('the Calendar’s week', () => {
  test('Week draws seven days under the week’s name, its arrows move a week, and the choice is kept', async () => {
    const drawn = await draw();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Week' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: /^Week of / })).toBeTruthy();
    expect(within(drawn.view.getByRole('grid')).getAllByRole('gridcell').length).toBe(7);
    const title = drawn.view.getByRole('heading', { name: /^Week of / }).textContent;
    fireEvent.click(drawn.view.getByRole('button', { name: 'Next week' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: /^Week of / }).textContent).not.toBe(title);
    fireEvent.click(drawn.view.getByRole('button', { name: 'Previous week' }));
    await settle();
    expect(drawn.view.getByRole('heading', { name: /^Week of / }).textContent).toBe(title);
    expect(
      JSON.parse(localStorage.getItem(calendarPrefsKey(IDS.me, PROJECT.id, 'calendar')) ?? '{}'),
    ).toMatchObject({ mode: 'week' });
    drawn.view.unmount();
  });

  test('opens as the person left it on this device', async () => {
    localStorage.setItem(
      calendarPrefsKey(IDS.me, PROJECT.id, 'my-view'),
      JSON.stringify({ v: 1, mode: 'week', spans: false, tray: false }),
    );
    const drawn = await draw({}, {}, 'my-view');
    expect(drawn.view.getByRole('heading', { name: /^Week of / })).toBeTruthy();
    expect(
      drawn.view.getByRole('button', { name: 'Show spans' }).getAttribute('aria-pressed'),
    ).toBe('false');
    expect(drawn.view.queryByRole('complementary')).toBeNull();
    drawn.view.unmount();
  });
});

describe('the Calendar’s keyboard', () => {
  test('arrows move the chosen day, which is the one cell in the tab order, PageDown the month and T today', async () => {
    const drawn = await draw();
    const today = cell(drawn.view, '2026-12-12');
    expect(today.tabIndex).toBe(0);
    act(() => {
      today.focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
    expectFocusOn(cell(drawn.view, '2026-12-13'));
    expect(cell(drawn.view, '2026-12-12').tabIndex).toBe(-1);
    await person().keyboard('{ArrowDown}');
    await settle();
    expectFocusOn(cell(drawn.view, '2026-12-20'));
    await person().keyboard('{ArrowUp}{ArrowLeft}');
    await settle();
    expectFocusOn(cell(drawn.view, '2026-12-12'));
    await person().keyboard('{Home}');
    await settle();
    const first = document.activeElement as HTMLElement;
    await person().keyboard('{End}');
    await settle();
    expect(document.activeElement === first).toBe(false);
    await person().keyboard('{PageDown}');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
    await person().keyboard('{PageUp}{PageUp}');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    await person().keyboard('t');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    expectFocusOn(cell(drawn.view, '2026-12-12'));
    drawn.view.unmount();
  });

  test('with single keys off (D-453), N and T do nothing and their hints are not drawn; the arrows and pages still move', async () => {
    const storage = memoryStorage();
    storage.setItem(singleKeysKey(IDS.me), 'off');
    const drawn = await draw({}, {}, undefined, storage);
    expect(drawn.view.queryByText('N', { selector: 'kbd' })).toBeNull();
    expect(drawn.view.queryByText('T', { selector: 'kbd' })).toBeNull();
    act(() => {
      cell(drawn.view, '2026-12-12').focus();
    });
    await person().keyboard('{PageUp}');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    await person().keyboard('tn');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    expect(drawn.view.queryByPlaceholderText(/^New item due /)).toBeNull();
    drawn.view.unmount();
  });

  test('an arrow past the month’s edge shows the month the day is in', async () => {
    const drawn = await draw();
    act(() => {
      cell(drawn.view, '2026-12-12').focus();
    });
    for (let week = 0; week < 3; week += 1) await person().keyboard('{ArrowDown}');
    await settle();
    expect(drawn.view.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
    drawn.view.unmount();
  });

  test('Enter opens the day’s list on its first item; the arrows walk it, Enter opens an item and Escape gives the focus back to the day', async () => {
    const drawn = await draw();
    act(() => {
      cell(drawn.view, '2026-12-15').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    const list = drawn.view.getByRole('dialog', { name: 'Items on Tue, Dec 15, 2026' });
    expect(within(list).getAllByRole('button', { name: /^WEB-2/ }).length).toBe(1);
    expect(document.activeElement?.getAttribute('data-item-id')).toBe(id(2));
    await person().keyboard('{ArrowDown}{ArrowUp}{End}{Home}{Enter}');
    expect(drawn.opened).toEqual([id(2)]);
    await person().keyboard('{Escape}');
    await wait(30);
    expect(drawn.view.queryByRole('dialog')).toBeNull();
    expectFocusOn(cell(drawn.view, '2026-12-15'));
    drawn.view.unmount();
  });

  test('an empty day’s list says so; its close button and a click away close it', async () => {
    const drawn = await draw();
    act(() => {
      cell(drawn.view, '2026-12-17').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    expect(drawn.view.getByText('Nothing on this day.')).toBeTruthy();
    await person().click(drawn.view.getByRole('button', { name: 'Close' }));
    await wait(30);
    expect(drawn.view.queryByRole('dialog')).toBeNull();
    act(() => {
      cell(drawn.view, '2026-12-17').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    fireEvent.pointerDown(document.body);
    await settle();
    expect(drawn.view.queryByRole('dialog')).toBeNull();
    drawn.view.unmount();
  });

  test('Alt with an arrow moves the focused item of the day’s list a day, said and sent as one change', async () => {
    const drawn = await draw();
    act(() => {
      cell(drawn.view, '2026-12-18').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    await person().keyboard('{Alt>}{ArrowRight}{/Alt}');
    await settle();
    expect(drawn.changes).toEqual([
      { request: { dueOn: '2026-12-19' }, shown: { startsOn: null, dueOn: '2026-12-19' } },
    ]);
    // The item has left the day: the focus stays in the list, which still closes on Escape.
    await person().keyboard('{Escape}');
    await wait(30);
    expect(drawn.view.queryByRole('dialog')).toBeNull();
    drawn.view.unmount();
  });

  test('a guest’s list is read only: no Alt move, and it says so', async () => {
    const drawn = await draw({ rights: { edit: false, containers: false } });
    act(() => {
      cell(drawn.view, '2026-12-18').focus();
    });
    await person().keyboard('{Enter}{Alt>}{ArrowRight}{/Alt}');
    await settle();
    expect(drawn.changes).toEqual([]);
    expect(drawn.view.getByText('Read only')).toBeTruthy();
    drawn.view.unmount();
  });

  test('Tab out of the list closes it', async () => {
    const drawn = await draw();
    act(() => {
      cell(drawn.view, '2026-12-15').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    fireEvent.blur(document.activeElement as HTMLElement, {
      relatedTarget: cell(drawn.view, '2026-12-12'),
    });
    await settle();
    expect(drawn.view.queryByRole('dialog')).toBeNull();
    drawn.view.unmount();
  });
});

describe('moving an item to another day', () => {
  test('a chip dragged to another day keeps its length, shown at once, and is said with Undo once the server took it', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-08');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-2'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-10');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    expect(cell(drawn.view, '2026-12-10').hasAttribute('data-drop')).toBe(true);
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    await settle();
    expect(drawn.changes).toEqual([
      {
        request: { startsOn: '2026-12-09', dueOn: '2026-12-17' },
        shown: { startsOn: '2026-12-09', dueOn: '2026-12-17' },
      },
    ]);
    expect(cell(drawn.view, '2026-12-10').hasAttribute('data-drop')).toBe(false);
    const undos = (): number => drawn.view.queryAllByRole('button', { name: 'Undo' }).length;
    const before = undos();
    act(() => {
      drawn.ends[0]?.('accepted');
    });
    await settle();
    expect(drawn.view.getByText('WEB-2 moved to Dec 9 – Dec 17.')).toBeTruthy();
    expect(undos()).toBe(before + 1);
    await person().click(present(drawn.view.getAllByRole('button', { name: 'Undo' }).at(-1)));
    expect(drawn.changes[1]).toEqual({
      request: { startsOn: '2026-12-07', dueOn: '2026-12-15' },
      shown: { startsOn: '2026-12-07', dueOn: '2026-12-15' },
    });
    drawn.view.unmount();
  });

  test('the day a chip is dropped on is the one under the pointer, even where another chip is drawn over it', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-18', [chip(drawn.view, 'WEB-2')]);
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-19', [chip(drawn.view, 'WEB-2')]);
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    expect(cell(drawn.view, '2026-12-19').hasAttribute('data-drop')).toBe(true);
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    expect(drawn.changes[0]?.request).toEqual({ dueOn: '2026-12-19' });
    drawn.view.unmount();
  });

  test('a due day alone and a start alone say what they now are', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-18');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-21');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    act(() => {
      drawn.ends[0]?.('accepted');
    });
    await settle();
    expect(drawn.view.getByText('WEB-4 now due Dec 21.')).toBeTruthy();
    pointerOver(drawn.view, '2026-12-14');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-6'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-15');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    act(() => {
      drawn.ends[1]?.('accepted');
    });
    await settle();
    expect(drawn.changes[1]?.request).toEqual({ startsOn: '2026-12-15' });
    expect(drawn.view.getByText('WEB-6 now starts Dec 15.')).toBeTruthy();
    drawn.view.unmount();
  });

  test('a drag let go outside the days, or given up with Escape, changes nothing and says it was cancelled', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-18');
    drag(chip(drawn.view, 'WEB-4'), drawn.view, null);
    expect(drawn.changes).toEqual([]);
    pointerOver(drawn.view, '2026-12-18');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-20');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(drawn.changes).toEqual([]);
    expect(drawn.view.getByText('Move cancelled.')).toBeTruthy();
    // Dropped on the day it stood on: no move.
    pointerOver(drawn.view, '2026-12-18');
    drag(chip(drawn.view, 'WEB-4'), drawn.view, '2026-12-18');
    expect(drawn.changes).toEqual([]);
    drawn.view.unmount();
  });

  test('a drag let go over its own chip is not also a click that opens the item', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-18');
    drag(chip(drawn.view, 'WEB-4'), drawn.view, '2026-12-19');
    fireEvent.click(chip(drawn.view, 'WEB-4'));
    expect(drawn.opened).toEqual([]);
    // The one click is let go, not the next.
    await wait(5);
    fireEvent.click(chip(drawn.view, 'WEB-4'));
    expect(drawn.opened).toEqual([id(4)]);
    drawn.view.unmount();
  });

  test('a drag the system takes away (a touch that scrolls) is given up as Escape gives it up', async () => {
    const drawn = await draw();
    pointerOver(drawn.view, '2026-12-18');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-20');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerCancel(document);
    await settle();
    expect(drawn.changes).toEqual([]);
    expect(drawn.view.getByText('Move cancelled.')).toBeTruthy();
    // A press the system takes away before it moved says nothing.
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerCancel(document);
    drawn.view.unmount();
  });

  test('a press that does not move is a click, and opens the item', async () => {
    const drawn = await draw();
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(document, { clientX: 10, clientY: 10 });
    fireEvent.click(chip(drawn.view, 'WEB-4'));
    expect(drawn.opened).toEqual([id(4)]);
    // A secondary button starts nothing.
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 2, clientX: 10, clientY: 10 });
    expect(drawn.changes).toEqual([]);
    drawn.view.unmount();
  });

  test('a change the server refuses says nothing moved, and is said by the refusal’s toast', async () => {
    const drawn = await draw({
      notes: new Map([
        [id(4), { words: 'The start is on or before the due date.', refused: true }],
      ]),
      movingBack: new Set([id(4)]),
    });
    // Away from its chip it names the item it is about.
    expect(drawn.view.getByText('WEB-4: The start is on or before the due date.')).toBeTruthy();
    expect(drawn.moved).toEqual([id(4)]);
    drawn.view.unmount();
  });

  test('a move the server refuses is never said as made: no Undo is offered', async () => {
    const drawn = await draw();
    const before = drawn.view.queryAllByRole('button', { name: 'Undo' }).length;
    pointerOver(drawn.view, '2026-12-18');
    fireEvent.pointerDown(chip(drawn.view, 'WEB-4'), { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-19');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    act(() => {
      drawn.ends[0]?.('refused');
    });
    await settle();
    expect(drawn.view.queryAllByRole('button', { name: 'Undo' }).length).toBe(before);
    drawn.view.unmount();
  });
});

describe('a quick add on a day', () => {
  const addOn = async (drawn: Drawn, date: string): Promise<HTMLInputElement> => {
    const target = cell(drawn.view, date);
    await person().hover(target);
    await person().click(within(target).getByRole('button', { name: /^Add an item due / }));
    await settle();
    return drawn.view.getByPlaceholderText(/^New item due /) as HTMLInputElement;
  };

  test('puts the item in the project’s current stage, due that day; Enter keeps the line open for the next', async () => {
    const made: unknown[] = [];
    const drawn = await draw(
      {},
      {
        createWorkItem: (_workspace, input) => {
          made.push(askedOf(input));
          return Promise.resolve({ title: input.title } as Awaited<
            ReturnType<Api['createWorkItem']>
          >);
        },
      },
    );
    const input = await addOn(drawn, '2026-12-17');
    expect(input.placeholder).toBe('New item due Dec 17');
    await person().type(input, 'Cookie policy{Enter}');
    await settle();
    expect(made).toEqual([
      { title: 'Cookie policy', projectId: PROJECT.id, parentId: id(1), dueOn: '2026-12-17' },
    ]);
    // Enter chains: the line is still open for the next title.
    expect(drawn.view.getByPlaceholderText(/^New item due /)).toBeTruthy();
    drawn.view.unmount();
  });

  test('a list pasted into a day’s line makes an item of each due that day (D-535)', async () => {
    const made: unknown[] = [];
    const drawn = await draw(
      {},
      {
        createWorkItems: (_workspace, { items }) => {
          made.push(...items.map(askedOf));
          return Promise.resolve({ items: [] });
        },
      },
    );
    const input = await addOn(drawn, '2026-12-17');
    await person().click(input);
    await person().paste('Bir\nİki');
    await person().click(drawn.view.getByRole('button', { name: 'Make 2' }));
    await settle();
    expect(made).toEqual(
      ['Bir', 'İki'].map((title) => ({
        title,
        projectId: PROJECT.id,
        parentId: id(1),
        dueOn: '2026-12-17',
      })),
    );
    drawn.view.unmount();
  });

  test('N on the chosen day opens it, and Escape discards what was typed and gives the day its focus back', async () => {
    const made: unknown[] = [];
    const drawn = await draw(
      {},
      {
        createWorkItem: (_w, input) => {
          made.push(askedOf(input));
          return Promise.reject(new Error('no'));
        },
      },
    );
    act(() => {
      cell(drawn.view, '2026-12-17').focus();
    });
    await person().keyboard('n');
    await settle();
    const input = drawn.view.getByPlaceholderText(/^New item due /);
    await person().type(input, 'Not wanted{Escape}');
    await wait(30);
    expect(drawn.view.queryByPlaceholderText(/^New item due /)).toBeNull();
    expect(made).toEqual([]);
    expectFocusOn(cell(drawn.view, '2026-12-17'));
    drawn.view.unmount();
  });

  test('a project with no open stage adds to the top, and a guest has no add at all', async () => {
    const made: unknown[] = [];
    const bare = await draw(
      {
        items: ITEMS.filter((each) => each.id !== id(1)),
        allItems: ITEMS.filter((each) => each.id !== id(1)),
      },
      {
        createWorkItem: (_w, input) => {
          made.push(askedOf(input));
          return Promise.resolve({} as Awaited<ReturnType<Api['createWorkItem']>>);
        },
      },
    );
    const input = await addOn(bare, '2026-12-17');
    await person().type(input, 'Orphan{Enter}');
    await settle();
    expect(made).toEqual([{ title: 'Orphan', projectId: PROJECT.id, dueOn: '2026-12-17' }]);
    bare.view.unmount();
    const guest = await draw({ rights: { edit: false, containers: false } });
    expect(guest.view.queryByRole('button', { name: /^Add an item due / })).toBeNull();
    act(() => {
      cell(guest.view, '2026-12-17').focus();
    });
    await person().keyboard('n');
    expect(guest.view.queryByPlaceholderText(/^New item due /)).toBeNull();
    guest.view.unmount();
  });
});

describe('the No dates tray', () => {
  test('the No dates switch opens and closes the tray, and says how many wait there', async () => {
    const drawn = await draw();
    const toggle = drawn.view.getByRole('button', { name: /^No dates/ });
    expect(toggle.textContent).toContain('1');
    const open = toggle.getAttribute('aria-pressed') === 'true';
    await person().click(toggle);
    await settle();
    expect(toggle.getAttribute('aria-pressed')).toBe(String(!open));
    await person().click(toggle);
    await settle();
    expect(toggle.getAttribute('aria-pressed')).toBe(String(open));
    drawn.view.unmount();
  });

  test('lists what has no day, opens an item on a click, and closes from inside with the focus going back to its switch', async () => {
    localStorage.setItem(
      calendarPrefsKey(IDS.me, PROJECT.id, 'calendar'),
      JSON.stringify({ v: 1, mode: 'month', spans: true, tray: true }),
    );
    const drawn = await draw();
    const tray = drawn.view.getByRole('complementary', { name: /No dates/ });
    expect(within(tray).getByText(/Drag one onto a day/)).toBeTruthy();
    fireEvent.click(within(tray).getByRole('button', { name: /Türkçe yerelleştirme/ }));
    expect(drawn.opened).toEqual([id(8)]);
    await person().click(within(tray).getByRole('button', { name: 'Close No dates' }));
    await settle();
    expect(drawn.view.queryByRole('complementary')).toBeNull();
    expectFocusOn(drawn.view.getByRole('button', { name: /^No dates/ }));
    drawn.view.unmount();
  });

  test('an item dragged onto a day is due on it; Shift + Enter gives it the chosen day', async () => {
    localStorage.setItem(
      calendarPrefsKey(IDS.me, PROJECT.id, 'calendar'),
      JSON.stringify({ v: 1, mode: 'month', spans: true, tray: true }),
    );
    const drawn = await draw();
    const row = drawn.view.getByRole('button', { name: /Türkçe yerelleştirme/ });
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-17');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    await settle();
    expect(drawn.changes).toEqual([
      { request: { dueOn: '2026-12-17' }, shown: { startsOn: null, dueOn: '2026-12-17' } },
    ]);
    act(() => {
      drawn.ends[0]?.('accepted');
    });
    await settle();
    expect(drawn.view.getByText('WEB-8 now due Dec 17.')).toBeTruthy();
    act(() => {
      row.focus();
    });
    await person().keyboard('{Enter}');
    expect(drawn.opened).toEqual([id(8)]);
    await person().keyboard('{Shift>}{Enter}{/Shift}');
    expect(drawn.changes[1]?.request).toEqual({ dueOn: '2026-12-12' });
    drawn.view.unmount();
  });

  test('a guest’s tray only lists: no drag, no Shift + Enter', async () => {
    localStorage.setItem(
      calendarPrefsKey(IDS.me, PROJECT.id, 'calendar'),
      JSON.stringify({ v: 1, mode: 'month', spans: true, tray: true }),
    );
    const drawn = await draw({ rights: { edit: false, containers: false } });
    const row = drawn.view.getByRole('button', { name: /Türkçe yerelleştirme/ });
    expect(drawn.view.getByText('Items without a start or a due date.')).toBeTruthy();
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    pointerOver(drawn.view, '2026-12-17');
    fireEvent.pointerMove(document, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(document, { clientX: 60, clientY: 60 });
    act(() => {
      row.focus();
    });
    await person().keyboard('{Shift>}{Enter}{/Shift}');
    expect(drawn.changes).toEqual([]);
    drawn.view.unmount();
  });
});

describe('what the Calendar tells', () => {
  test('a guest is told it is for reading, and a chip is not a drag handle', async () => {
    const drawn = await draw({ rights: { edit: false, containers: false } });
    expect(drawn.view.getByText('Guests can read the plan. Members change dates.')).toBeTruthy();
    pointerOver(drawn.view, '2026-12-18');
    drag(chip(drawn.view, 'WEB-4'), drawn.view, '2026-12-19');
    expect(drawn.changes).toEqual([]);
    drawn.view.unmount();
  });

  test('a card shows under the pointer on a chip after a rest, with its status, dates and who has it; Escape closes it', async () => {
    const drawn = await draw();
    await person().hover(chip(drawn.view, 'WEB-2'));
    await wait(520);
    const card = drawn.view.getByRole('tooltip');
    expect(card.textContent).toContain('Wireframes for key pages');
    expect(card.textContent).toContain('In progress');
    // The pointer on the card keeps it; leaving it lets it go, and a scroll takes it at once.
    fireEvent.pointerEnter(card);
    fireEvent.pointerLeave(card);
    await wait(200);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    await person().hover(chip(drawn.view, 'WEB-4'));
    await wait(520);
    expect(drawn.view.getByRole('tooltip')).toBeTruthy();
    fireEvent.scroll(drawn.view.getByRole('grid'));
    await settle();
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    await person().hover(chip(drawn.view, 'WEB-2'));
    await wait(520);
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    // Leaving the chip before the rest shows nothing.
    fireEvent.pointerEnter(chip(drawn.view, 'WEB-4'));
    fireEvent.pointerLeave(chip(drawn.view, 'WEB-4'));
    await wait(520);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    drawn.view.unmount();
  });

  test('an empty month says what to do, or for a guest what is so', async () => {
    const empty = await draw({
      items: JUST_THE_STAGE,
      allItems: JUST_THE_STAGE,
    });
    expect(empty.view.getByText('Nothing is dated in December 2026')).toBeTruthy();
    expect(empty.view.getByText(/Drag an item from No dates onto a day/)).toBeTruthy();
    empty.view.unmount();
    const guest = await draw({
      items: JUST_THE_STAGE,
      allItems: JUST_THE_STAGE,
      rights: { edit: false, containers: false },
    });
    expect(guest.view.getByText('No item in this project has a date here.')).toBeTruthy();
    guest.view.unmount();
  });

  test('the panel gets the focus back on the item’s chip, and J and K step through the items in the order they fall', async () => {
    const drawn = await draw();
    act(() => {
      drawn.actions.view.current?.focusItem(id(4));
    });
    expectFocusOn(chip(drawn.view, 'WEB-4'));
    act(() => {
      drawn.actions.view.current?.focusItem(id(8));
    });
    expectFocusOn(cell(drawn.view, '2026-12-12'));
    const step = drawn.actions.view.current?.stepItem;
    expect(step?.(id(2), 1)).toBe(id(3));
    expect(step?.(id(2), -1)).toBeNull();
    expect(step?.(id(8), 1)).toBeNull();
    drawn.view.unmount();
    expect(drawn.actions.view.current).toBeNull();
  });

  test('a Calendar of its own per view: another view draws its own month, spans and tray', async () => {
    localStorage.setItem(
      calendarPrefsKey(IDS.me, PROJECT.id, 'v1'),
      JSON.stringify({ v: 1, mode: 'week', spans: true, tray: null }),
    );
    const drawn = await draw({}, {}, 'v1');
    expect(drawn.view.getByRole('heading', { name: /^Week of / })).toBeTruthy();
    drawn.view.unmount();
    const other = await draw();
    expect(other.view.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    other.view.unmount();
  });
});

describe('the Calendar on a phone', () => {
  test('is an agenda: a month to choose a day from and, under it, the days with something due, each under its header, items in rows', async () => {
    await asPhone(async () => {
      const drawn = await draw();
      expect(drawn.view.queryByRole('grid', { name: /Calendar of/ })).toBeNull();
      expect(drawn.view.queryByRole('button', { name: 'Week' })).toBeNull();
      const days = drawn.view.getByRole('group', { name: /Days of December 2026/ });
      expect(within(days).getAllByRole('button').length).toBe(42);
      // The chosen day is today, always listed, whether or not something is due.
      expect(drawn.view.getByRole('heading', { name: /Today, Dec 12/ })).toBeTruthy();
      expect(drawn.view.getByText('Nothing due')).toBeTruthy();
      const day = within(days).getByRole('button', { name: /Dec 15, 2026, 1 item/ });
      fireEvent.click(day);
      await settle();
      expect(day.getAttribute('aria-pressed')).toBe('true');
      const row = drawn.view.getByRole('button', { name: /Wireframes for key pages/ });
      expect(row.textContent).toContain('Due · started Dec 7');
      fireEvent.click(row);
      expect(drawn.opened).toEqual([id(2)]);
      fireEvent.click(drawn.view.getByRole('button', { name: 'Next month' }));
      await settle();
      expect(drawn.view.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
      expect(drawn.view.getByText('Nothing due in the next three weeks.')).toBeTruthy();
      drawn.view.unmount();
    });
  });

  test("heads its month with the language's own short day names, whole", async () => {
    await asPhone(async () => {
      const drawn = await draw();
      const days = drawn.view.getByRole('group', { name: /Days of December 2026/ });
      const names = Array.from(days.querySelectorAll('[aria-hidden="true"]'))
        .map((each) => each.textContent)
        .slice(0, 7);
      expect(names).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
      drawn.view.unmount();
    });
  });

  test('says an item that starts there and is late, and a due day alone', async () => {
    await asPhone(async () => {
      const drawn = await draw();
      const days = drawn.view.getByRole('group', { name: /Days of December 2026/ });
      fireEvent.click(within(days).getByRole('button', { name: /Dec 9, 2026/ }));
      await settle();
      const late = drawn.view.getByRole('button', { name: /Late copy/ });
      expect(late.textContent).toContain('Due Dec 9');
      expect(late.textContent).toContain('3 days late');
      fireEvent.click(within(days).getByRole('button', { name: /Dec 7, 2026/ }));
      await settle();
      // Listed on the day it starts, and again on the day it falls due.
      const rows = drawn.view.getAllByRole('button', { name: /Wireframes/ });
      expect(rows.length).toBe(2);
      expect(rows[0]?.textContent).toContain('Starts · due Dec 15');
      expect(rows[1]?.textContent).toContain('Due · started Dec 7');
      fireEvent.click(within(days).getByRole('button', { name: /Dec 14, 2026/ }));
      await settle();
      expect(drawn.view.getByRole('button', { name: /Accessibility pass/ }).textContent).toContain(
        'Starts Dec 14',
      );
      drawn.view.unmount();
    });
  });
});
