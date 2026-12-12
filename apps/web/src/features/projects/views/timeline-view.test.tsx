/**
 * A project's Timeline (design 2026-12-12, D-398): the List's rows down the left, each item on its days — a bar, a milestone,
 * a bar whose start is assumed, an open one — the stages' spans, the No dates tray, the zoom and Today, the keyboard, a guest's
 * and a phone's way to read it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { act, createEvent, fireEvent, within } from '@testing-library/react';
import { WORKDAY_MINUTES, type ProjectDetail, type SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import TimelineView from './timeline-view';
import { timelinePrefsKey } from './timeline-prefs';
import type { ProjectViewProps, ProjectWork, WorkActions } from './project-views';

installDom();

afterEach(() => {
  localStorage.clear();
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
  parentId: null,
  depth: 1,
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

const ITEMS: readonly SnapshotItem[] = [
  anItem(1, { typeId: STAGE_TYPE, title: 'Design' }),
  anItem(2, {
    parentId: id(1),
    depth: 2,
    title: 'Wireframes for key pages',
    statusId: DOING,
    startsOn: '2026-12-07',
    dueOn: '2026-12-15',
    assigneeId: IDS.alice,
  }),
  anItem(3, {
    parentId: id(2),
    depth: 3,
    title: 'Home page',
    state: 'done',
    statusId: DONE,
    dueOn: '2026-12-08',
  }),
  anItem(4, { parentId: id(1), depth: 2, title: 'Design review', dueOn: '2026-12-18' }),
  anItem(5, {
    parentId: id(1),
    depth: 2,
    title: 'Copy for pricing',
    dueOn: '2026-12-16',
    estimateMinutes: 3 * WORKDAY_MINUTES,
  }),
  anItem(6, { parentId: id(1), depth: 2, title: 'Accessibility pass', startsOn: '2026-12-14' }),
  anItem(7, { parentId: id(1), depth: 2, title: 'Late copy', dueOn: '2026-12-09' }),
  anItem(8, { parentId: id(1), depth: 2, title: 'Türkçe yerelleştirme' }),
];

interface Drawn {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly opened: string[];
  readonly actions: WorkActions;
  /** Draws the same work as another tab: a saved Timeline after the standard one. */
  readonly asView: (viewId: string) => Promise<void>;
}

const draw = async (over: Partial<ProjectWork> = {}, viewId?: string): Promise<Drawn> => {
  const opened: string[] = [];
  // Both branches open, as a person who opened them left them on this device.
  if (localStorage.getItem(`purlay.projects.expanded.${PROJECT.id}`) === null)
    localStorage.setItem(`purlay.projects.expanded.${PROJECT.id}`, JSON.stringify([id(1), id(2)]));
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
    changes: { change: () => new Promise(() => undefined) },
    blockedBy: new Map(),
    links: [],
    linkedItems: [],
    blocks: new Map(),
    ...over,
  };
  const actions: WorkActions = {
    open: (itemId) => {
      opened.push(itemId);
    },
    change: () => undefined,
    movedBack: () => undefined,
    dismissNote: () => undefined,
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    focusItem: { current: null },
    stepItem: { current: null },
  };
  const props: ProjectViewProps = {
    work,
    view: {
      grouping: null,
      sort: 'manual',
      openId: null,
      ...(viewId === undefined ? {} : { id: viewId }),
    },
    actions,
    items: work.items,
    label: PROJECT.name,
  };
  const switchTo: { current: ((viewId: string) => void) | null } = { current: null };
  // The screen switching tabs: the same work drawn as another view, the providers around it kept.
  const Tabs = (): React.JSX.Element => {
    const [viewId, setViewId] = useState(props.view.id);
    switchTo.current = setViewId;
    return (
      <TimelineView
        {...props}
        view={{ ...props.view, ...(viewId === undefined ? {} : { id: viewId }) }}
      />
    );
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Tabs />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi() },
  );
  await settle();
  const asView = async (next: string): Promise<void> => {
    act(() => {
      switchTo.current?.(next);
    });
    await settle();
  };
  return { view, opened, actions, asView };
};

/** What a query found, or the test fails there: an element the test needs is never assumed. */
const present = <T,>(found: T | null | undefined): T => {
  if (found === null || found === undefined) throw new Error('not drawn');
  return found;
};

const rowNamed = (drawn: Drawn, name: RegExp): HTMLElement => drawn.view.getByRole('row', { name });

describe('the Timeline', () => {
  test('draws the List’s rows: the stage with its work’s span and count, each item on its days', async () => {
    const drawn = await draw();
    const grid = drawn.view.getByRole('treegrid', { name: 'Timeline of Website relaunch' });
    // The column names' row, then the eight items'.
    expect(grid.getAttribute('aria-rowcount')).toBe('9');
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Item', 'Dates']);
    expect(
      rowNamed(drawn, /^Design, 1 of 7 done, Dec 7 – Dec 18$/).getAttribute('aria-expanded'),
    ).toBe('true');
    const wireframes = rowNamed(drawn, /^WEB-2 Wireframes for key pages/);
    expect(wireframes.getAttribute('aria-label')).toBe(
      'WEB-2 Wireframes for key pages, In progress, Dec 7 – Dec 15, 9 days, Alice',
    );
    expect(wireframes.querySelector('[data-timeline-bar="bar"]')).not.toBeNull();
    // Its sub-item done: the count and the progress line under the bar.
    expect(wireframes.querySelector('[data-timeline-progress]')).not.toBeNull();
    expect(
      rowNamed(drawn, /^WEB-4 Design review/).querySelector('[data-timeline-milestone]'),
    ).not.toBeNull();
    const assumed = rowNamed(drawn, /^WEB-5 Copy for pricing/);
    expect(assumed.getAttribute('aria-label')).toContain(
      'due Dec 16, start assumed Dec 14 from its estimate',
    );
    expect(assumed.querySelector('[data-timeline-bar="assumed"]')?.className).toContain(
      'timeline-hatch',
    );
    expect(assumed.textContent).toContain('Start assumed from its 3-day estimate');
    const open = rowNamed(drawn, /^WEB-6 Accessibility pass/);
    expect(open.querySelector('[data-timeline-bar="open"]')).not.toBeNull();
    expect(open.textContent).toContain('No due date');
    expect(rowNamed(drawn, /^WEB-7 Late copy/).getAttribute('aria-label')).toContain(
      'due Dec 9, 3 days late',
    );
    expect(rowNamed(drawn, /^WEB-8 Türkçe/).textContent).toContain('No dates');
    // Today's line and its flag, the weekends shaded at a week's zoom.
    expect(grid.querySelector('[data-timeline-today]')).not.toBeNull();
    expect(grid.querySelector('[data-timeline-today-flag]')?.textContent).toBe('Today Dec 12');
    expect(grid.querySelectorAll('[data-timeline-weekend]').length).toBeGreaterThan(0);
    drawn.view.unmount();
  });

  test('a row or a bar opens its item; a branch folds from its chevron and from the arrows', async () => {
    const drawn = await draw();
    const wireframes = rowNamed(drawn, /^WEB-2 Wireframes/);
    fireEvent.click(present(wireframes.querySelector('[data-timeline-bar]')));
    fireEvent.click(present(within(rowNamed(drawn, /^WEB-4 /)).getAllByRole('gridcell')[0]));
    expect(drawn.opened).toEqual([id(2), id(4)]);
    fireEvent.click(
      drawn.view.getByRole('button', { name: 'Hide what is under Wireframes for key pages' }),
    );
    await settle();
    expect(drawn.view.queryByRole('row', { name: /^WEB-3 Home page/ })).toBeNull();
    const stage = rowNamed(drawn, /^Design,/);
    act(() => {
      stage.focus();
    });
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    await settle();
    expect(drawn.view.getByRole('treegrid').getAttribute('aria-rowcount')).toBe('2');
    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    await settle();
    expect(drawn.view.getByRole('treegrid').getAttribute('aria-rowcount')).toBe('8');
    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    await wait(20);
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^WEB-2 /);
    const second = document.activeElement as HTMLElement;
    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    await wait(20);
    expectFocusOn(rowNamed(drawn, /^Design,/));
    for (const key of ['End', 'Home', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp']) {
      fireEvent.keyDown(document.activeElement as HTMLElement, { key });
      await wait(20);
    }
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Enter' });
    expect(drawn.opened.at(-1)).toBe(id(1));
    drawn.view.unmount();
  });

  test('the panel gives the focus back to a row, and J and K step through the rows', async () => {
    const drawn = await draw();
    expect(drawn.actions.stepItem?.current?.(id(2), 1)).toBe(id(3));
    expect(drawn.actions.stepItem?.current?.(id(1), -1)).toBeNull();
    expect(drawn.actions.stepItem?.current?.('gone', 1)).toBeNull();
    act(() => {
      drawn.actions.focusItem.current?.(id(4));
    });
    await wait(20);
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^WEB-4 /);
    drawn.view.unmount();
    expect(drawn.actions.focusItem.current).toBeNull();
  });

  test('a bar under the pointer shows its card after a moment, and Escape or leaving takes it away', async () => {
    const drawn = await draw();
    const bar = present(rowNamed(drawn, /^WEB-2 Wireframes/).querySelector('[data-timeline-bar]'));
    fireEvent.pointerEnter(bar);
    await wait(400);
    const card = drawn.view.getByRole('tooltip');
    expect(card.textContent).toContain('WEB-2');
    expect(card.textContent).toContain('In progress');
    expect(card.textContent).toContain('Dec 7 – Dec 15 · 9 days, 7 working');
    expect(card.textContent).toContain('Alice');
    expect(card.textContent).toContain('1 of 1 done');
    // The pointer may cross onto the card and stay: it is kept while the pointer is on it.
    fireEvent.pointerLeave(bar);
    fireEvent.pointerEnter(drawn.view.getByRole('tooltip'));
    await wait(200);
    expect(drawn.view.getByRole('tooltip')).toBeTruthy();
    // Escape closes it wherever the focus is.
    const escape = createEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent(document.body, escape);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    const late = present(rowNamed(drawn, /^WEB-7 /).querySelector('[data-timeline-milestone]'));
    fireEvent.pointerEnter(late);
    await wait(400);
    expect(drawn.view.getByRole('tooltip').textContent).toContain('Due Dec 9, 3 days ago');
    fireEvent.pointerLeave(late);
    await wait(200);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    const assumed = present(rowNamed(drawn, /^WEB-5 /).querySelector('[data-timeline-bar]'));
    fireEvent.pointerEnter(assumed);
    await wait(400);
    expect(drawn.view.getByRole('tooltip').textContent).toContain(
      'Start assumed from the estimate',
    );
    const open = present(rowNamed(drawn, /^WEB-6 /).querySelector('[data-timeline-bar]'));
    fireEvent.pointerEnter(open);
    await wait(400);
    expect(drawn.view.getByRole('tooltip').textContent).toContain('Starts Dec 14, no due date');
    fireEvent.click(open);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    drawn.view.unmount();
  });

  test('the No dates tray lists the undated work, opens an item, and its choice is kept for this view', async () => {
    const drawn = await draw({}, 'saved-view-1');
    const toggle = drawn.view.getByRole('button', { name: /^No dates/ });
    expect(toggle.textContent).toContain('1');
    // The window here is narrower than the tray's width, so it starts closed.
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    await settle();
    const tray = drawn.view.getByRole('complementary', { name: /No dates/ });
    fireEvent.click(present(tray.querySelector('button:not([aria-label])')));
    expect(drawn.opened).toEqual([id(8)]);
    expect(
      JSON.parse(
        localStorage.getItem(timelinePrefsKey(IDS.me, PROJECT.id, 'saved-view-1')) ?? '{}',
      ),
    ).toMatchObject({ tray: true });
    fireEvent.click(drawn.view.getByRole('button', { name: 'Close No dates' }));
    await settle();
    expect(drawn.view.queryByRole('complementary', { name: /No dates/ })).toBeNull();
    drawn.view.unmount();
  });

  test('a tray of everything dated says so, and one of more than it lists says how many more', async () => {
    localStorage.setItem(
      timelinePrefsKey(IDS.me, PROJECT.id, 'timeline'),
      JSON.stringify({ v: 1, zoom: 'week', tray: true }),
    );
    const dated = await draw({ items: ITEMS.filter((item) => item.id !== id(8)) });
    expect(dated.view.getByText('Everything has a date.')).toBeTruthy();
    dated.view.unmount();
    const many = Array.from({ length: 203 }, (_, at) =>
      anItem(100 + at, { title: `Loose ${String(at)}`, estimateMinutes: 2 * WORKDAY_MINUTES }),
    );
    const full = await draw({ items: [...ITEMS, ...many] });
    const tray = full.view.getByRole('complementary', { name: /No dates/ });
    expect(tray.textContent).toContain('And 4 more: search to find one.');
    expect(tray.textContent).toContain('2d');
    full.view.unmount();
  });

  test('the zoom’s presets are kept, Today and the keys move the grid, and Ctrl with the wheel zooms', async () => {
    const drawn = await draw();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Month' }));
    await wait(300);
    expect(drawn.view.getByRole('button', { name: 'Month' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(
      JSON.parse(localStorage.getItem(timelinePrefsKey(IDS.me, PROJECT.id, 'timeline')) ?? '{}'),
    ).toMatchObject({ zoom: 'month' });
    expect(drawn.view.getByRole('status').textContent).toBe('Zoom: Month');
    // At a month's zoom the weekends are not shaded and the scale reads months.
    const grid = drawn.view.getByRole('treegrid');
    expect(grid.querySelectorAll('[data-timeline-weekend]').length).toBe(0);
    fireEvent.click(drawn.view.getByRole('button', { name: 'Today' }));
    const row = rowNamed(drawn, /^Design,/);
    for (const key of ['+', '+', '-', 't']) {
      fireEvent.keyDown(row, { key });
      await wait(260);
    }
    // The engine here gives a wheel event no modifier keys of its own: the Ctrl is put on the event.
    const pinch = new WheelEvent('wheel', {
      deltaY: -100,
      clientX: 400,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(pinch, 'ctrlKey', { value: true });
    act(() => {
      grid.dispatchEvent(pinch);
    });
    expect(pinch.defaultPrevented).toBe(true);
    fireEvent.wheel(grid, { deltaY: 100 });
    // The frame's change is drawn as the wait ends, and the zoom rests a moment after that.
    await wait(50);
    await wait(250);
    expect(drawn.view.getByRole('button', { name: 'Day' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    drawn.view.unmount();
  });

  test('a guest reads the plan and is told members change dates', async () => {
    const drawn = await draw({ rights: { edit: false, containers: false } });
    expect(drawn.view.getByText('Guests can read the plan. Members change dates.')).toBeTruthy();
    drawn.view.unmount();
  });

  test('with nothing dated, the grid says how an item comes onto it', async () => {
    const undated = ITEMS.map((item) => ({ ...item, startsOn: null, dueOn: null }));
    const member = await draw({ items: undated });
    expect(member.view.getByText('Nothing on the timeline yet')).toBeTruthy();
    expect(member.view.getByText(/Give an item a start or a due date/)).toBeTruthy();
    member.view.unmount();
    const guest = await draw({ items: undated, rights: { edit: false, containers: false } });
    expect(guest.view.getByText('No item has a start or a due date yet.')).toBeTruthy();
    guest.view.unmount();
  });

  test('on a phone it is for reading, with a list beside the chart', async () => {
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
      // A day's zoom kept on a computer opens at a week on a phone, which offers week and month.
      localStorage.setItem(
        timelinePrefsKey(IDS.me, PROJECT.id, 'timeline'),
        JSON.stringify({ v: 1, zoom: 'day', tray: true }),
      );
      const drawn = await draw();
      expect(drawn.view.getByText(/On a phone the timeline is for reading/)).toBeTruthy();
      expect(drawn.view.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe(
        'true',
      );
      expect(drawn.view.queryByRole('button', { name: 'Day' })).toBeNull();
      expect(drawn.view.queryByRole('button', { name: /^No dates/ })).toBeNull();
      fireEvent.click(drawn.view.getByRole('button', { name: 'List' }));
      await settle();
      expect(drawn.view.queryByRole('treegrid')).toBeNull();
      const list = present(drawn.view.container.querySelector<HTMLElement>('[data-timeline-list]'));
      expect(within(list).getByRole('rowheader').textContent).toBe('Design');
      // Every depth is listed, a sub-item under its parent.
      expect(list.textContent).toContain('Home page');
      expect(list.textContent).toContain('Dec 7 – Dec 15');
      expect(list.textContent).toContain('Due Dec 18');
      expect(list.textContent).toContain('Starts Dec 14, no due date');
      expect(list.textContent).toContain('3 days late');
      fireEvent.click(present(list.querySelector(`[data-item-id="${id(4)}"]`)));
      fireEvent.keyDown(present(list.querySelector(`[data-item-id="${id(2)}"]`)), { key: 'Enter' });
      fireEvent.keyDown(present(list.querySelector(`[data-item-id="${id(2)}"]`)), { key: 'a' });
      expect(drawn.opened).toEqual([id(4), id(2)]);
      drawn.view.unmount();
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', real);
    }
  });

  test('a grid with room opens at today, and under reduced motion a preset is taken at once', async () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const media = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: (): number => 1_000,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }),
    });
    try {
      const drawn = await draw();
      const grid = drawn.view.getByRole('treegrid');
      // Today sits about a third into the lane: the past three weeks or so stay in sight.
      expect(grid.scrollLeft).toBeGreaterThan(0);
      fireEvent.click(drawn.view.getByRole('button', { name: 'Quarter' }));
      await wait(200);
      expect(grid.style.getPropertyValue('--day')).toBe('2px');
      expect(drawn.view.getByRole('button', { name: 'Quarter' }).getAttribute('aria-pressed')).toBe(
        'true',
      );
      drawn.view.unmount();
    } finally {
      if (width === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
      else Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
      if (media === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', media);
    }
  });

  test('two fingers zoom between them; a scroll takes a card away; a key the grid has no use for is left alone', async () => {
    const drawn = await draw();
    const grid = drawn.view.getByRole('treegrid');
    const touch = (type: string, pointerId: number, clientX: number): void => {
      const event = new PointerEvent(type, { pointerId, clientX, clientY: 100, bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      act(() => {
        grid.dispatchEvent(event);
      });
    };
    // A mouse is not a finger.
    fireEvent.pointerDown(grid, { pointerId: 9, pointerType: 'mouse' });
    touch('pointerdown', 1, 100);
    touch('pointermove', 1, 100);
    touch('pointerdown', 2, 200);
    touch('pointermove', 2, 300);
    await wait(250);
    expect(grid.style.getPropertyValue('--day')).toBe('32px');
    touch('pointerup', 1, 100);
    touch('pointermove', 3, 100);
    touch('pointercancel', 2, 300);
    const bar = present(rowNamed(drawn, /^WEB-2 /).querySelector('[data-timeline-bar]'));
    fireEvent.pointerEnter(bar);
    await wait(400);
    expect(drawn.view.getByRole('tooltip')).toBeTruthy();
    fireEvent.scroll(grid);
    await settle();
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    const row = rowNamed(drawn, /^WEB-2 /);
    const quiet = createEvent.keyDown(row, { key: 'x' });
    fireEvent(row, quiet);
    expect(quiet.defaultPrevented).toBe(false);
    drawn.view.unmount();
  });

  test('a saved Timeline keeps its own zoom: moving to it from the standard tab draws it at its own', async () => {
    localStorage.setItem(
      timelinePrefsKey(IDS.me, PROJECT.id, 'saved-view-2'),
      JSON.stringify({ v: 1, zoom: 'quarter', tray: false }),
    );
    const drawn = await draw();
    expect(drawn.view.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await drawn.asView('saved-view-2');
    expect(drawn.view.getByRole('button', { name: 'Quarter' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(drawn.view.getByRole('treegrid').style.getPropertyValue('--day')).toBe('2px');
    // The standard tab's own choice was not written over.
    expect(localStorage.getItem(timelinePrefsKey(IDS.me, PROJECT.id, 'timeline'))).toBeNull();
    drawn.view.unmount();
  });

  test('of hundreds of rows only a window is drawn, and the row with the tab stop stays while the grid scrolls away', async () => {
    const many = Array.from({ length: 300 }, (_, at) =>
      anItem(200 + at, { title: `Row ${String(at)}`, dueOn: '2026-12-20' }),
    );
    const drawn = await draw({ items: [...ITEMS, ...many] });
    const grid = drawn.view.getByRole('treegrid');
    expect(grid.getAttribute('aria-rowcount')).toBe('309');
    const drawnRows = (): number => grid.querySelectorAll('[data-timeline-row]').length;
    expect(drawnRows()).toBeLessThan(50);
    const first = rowNamed(drawn, /^Design,/);
    act(() => {
      first.focus();
    });
    act(() => {
      grid.scrollTop = 6_000;
    });
    fireEvent.scroll(grid);
    await settle();
    expect(drawnRows()).toBeLessThan(50);
    expect(rowNamed(drawn, /^Design,/).getAttribute('tabindex')).toBe('0');
    expect(drawn.view.queryByRole('row', { name: /^WEB-201 / })).toBeNull();
    drawn.view.unmount();
  });

  test('from the keyboard, the focused row shows its card, and the card goes with the focus', async () => {
    const drawn = await draw();
    const row = rowNamed(drawn, /^WEB-2 /);
    act(() => {
      row.focus();
    });
    await wait(400);
    expect(drawn.view.getByRole('tooltip').textContent).toContain('Wireframes for key pages');
    // The lane's cell says the dates in words, for a screen reader read cell by cell.
    expect(within(row).getAllByRole('gridcell')[1]?.textContent).toContain(
      'Dec 7 – Dec 15, 9 days',
    );
    fireEvent.blur(drawn.view.getByRole('treegrid'), { relatedTarget: document.body });
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    drawn.view.unmount();
  });
});
