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
import { singleKeysKey } from '../../shortcuts/single-keys';
import type { ClientStorage } from '../../../data/browser-storage';
import { memoryStorage } from '../../../testing/fakes';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import TimelineView from './timeline-view';
import { timelinePrefsKey } from './timeline-prefs';
import { perDayOf } from './timeline-model';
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
  /** The writes the screen asked for: the item and what it asked to change. */
  readonly changed: { readonly id: string; readonly request: unknown }[];
  /** Draws the same work as another tab: a saved Timeline after the standard one. */
  readonly asView: (viewId: string) => Promise<void>;
}

const draw = async (
  over: Partial<ProjectWork> = {},
  viewId?: string,
  /** The page's storage, for what a person kept (single keys off, D-453). */
  storage?: ClientStorage,
): Promise<Drawn> => {
  const opened: string[] = [];
  const changed: { id: string; request: unknown }[] = [];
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
    change: (item, _to, request) => {
      changed.push({ id: item.id, request });
    },
    movedBack: () => undefined,
    noteRefused: () => undefined,
    dismissNote: () => undefined,
    keepNotes: () => undefined,
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    focusItem: { current: null },
    stepItem: { current: null },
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
    { api: aSignedInApi(), ...(storage === undefined ? {} : { storage }) },
  );
  await settle();
  const asView = async (next: string): Promise<void> => {
    act(() => {
      switchTo.current?.(next);
    });
    await settle();
  };
  return { view, opened, actions, changed, asView };
};

/** What a query found, or the test fails there: an element the test needs is never assumed. */
const present = <T,>(found: T | null | undefined): T => {
  if (found === null || found === undefined) throw new Error('not drawn');
  return found;
};

const rowNamed = (drawn: Drawn, name: RegExp): HTMLElement => drawn.view.getByRole('row', { name });

/** Links between the fixture's items: WEB-2 blocks WEB-4 and WEB-5, and WEB-3 blocks WEB-4. */
const LINKS: ProjectWork['links'] = [
  { id: id(950), kind: 'blocks', sourceId: id(2), targetId: id(4) },
  { id: id(951), kind: 'blocks', sourceId: id(2), targetId: id(5) },
  { id: id(952), kind: 'blocks', sourceId: id(3), targetId: id(4) },
];

/** How many arrows are drawn in each look: plain, critical, lit or a conflict; the layer draws a look's arrows as one path. */
const arrowsIn = (drawn: Drawn): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const each of drawn.view.container.querySelectorAll('[data-dependency]'))
    counts[each.getAttribute('data-dependency') ?? ''] = Number(each.getAttribute('data-arrows'));
  return counts;
};

describe('the Timeline’s dependencies', () => {
  test('draws an arrow for each blocks link in one layer, hidden from a screen reader, a conflict apart', async () => {
    const drawn = await draw({ links: LINKS });
    const layer = present(drawn.view.container.querySelector('[data-timeline-arrows]'));
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(drawn.view.container.querySelectorAll('[data-timeline-arrows]').length).toBe(1);
    // WEB-2 ends Dec 15: WEB-4 starts Dec 18, WEB-3 ends Dec 8; WEB-5's assumed start, Dec 14, is before it ends.
    expect(arrowsIn(drawn)).toEqual({ plain: 2, conflict: 1 });
    drawn.view.unmount();
  });

  test('draws nothing for relates links, and no layer when no link is drawn', async () => {
    const none = await draw({
      links: [{ id: id(953), kind: 'relates', sourceId: id(2), targetId: id(4) }],
    });
    expect(none.view.container.querySelector('[data-timeline-arrows]')).toBeNull();
    none.view.unmount();
  });

  test('a row says what blocks it and, where it starts before a blocker ends, says so on the bar and in its name', async () => {
    const drawn = await draw({ links: LINKS });
    const copy = rowNamed(drawn, /^WEB-5 Copy for pricing/);
    expect(copy.getAttribute('aria-label')).toContain('blocked by WEB-2, starts before WEB-2 ends');
    expect(copy.textContent).toContain('Starts before WEB-2 ends');
    expect(rowNamed(drawn, /^WEB-4 Design review/).getAttribute('aria-label')).toContain(
      'blocked by WEB-2, WEB-3',
    );
    expect(rowNamed(drawn, /^WEB-4 Design review/).textContent).not.toContain('Starts before');
    drawn.view.unmount();
  });

  test('a blocker in another project is named as such and drawn from the days its link carries', async () => {
    const drawn = await draw({
      links: [{ id: id(954), kind: 'blocks', sourceId: id(960), targetId: id(6) }],
      linkedItems: [
        {
          id: id(960),
          key: 'OPS-9',
          title: 'Ship the DNS change',
          state: 'open',
          startsOn: '2026-12-01',
          dueOn: '2026-12-10',
          projectId: id(701),
          projectName: 'Operations',
          archived: false,
        },
      ],
    });
    expect(rowNamed(drawn, /^WEB-6 Accessibility pass/).getAttribute('aria-label')).toContain(
      'blocked by OPS-9 (other project)',
    );
    expect(arrowsIn(drawn)).toEqual({ plain: 1 });
    drawn.view.unmount();
  });

  test('the critical path switch rings the path, says it in words, and shows the slack after an item off it', async () => {
    const drawn = await draw({ links: LINKS });
    const switchButton = drawn.view.getByRole('button', { name: 'Critical path' });
    expect(switchButton.getAttribute('aria-pressed')).toBe('false');
    expect(drawn.view.container.querySelector('[data-timeline-slack]')).toBeNull();
    fireEvent.click(switchButton);
    await settle();
    expect(switchButton.getAttribute('aria-pressed')).toBe('true');
    expect(drawn.view.getByText(/Critical path, ringed: 2 items, ends Dec 18/)).toBeTruthy();
    const wireframes = rowNamed(drawn, /^WEB-2 Wireframes/);
    expect(wireframes.getAttribute('aria-label')).toContain('on the critical path');
    expect(wireframes.textContent).toContain('Critical');
    expect(present(wireframes.querySelector('[data-timeline-bar]')).className).toContain(
      'ring-timeline-critical',
    );
    expect(arrowsIn(drawn)).toEqual({ critical: 1, conflict: 1, plain: 1 });
    // WEB-3 ended Dec 8 and WEB-4 starts Dec 18: seven working days between.
    const home = rowNamed(drawn, /^WEB-3 Home page/);
    expect(home.getAttribute('aria-label')).toContain('7 working days of slack');
    expect(home.textContent).toContain('7 working days of slack');
    expect(home.querySelector('[data-timeline-slack]')).not.toBeNull();
    fireEvent.click(switchButton);
    await settle();
    expect(drawn.view.container.querySelector('[data-timeline-slack]')).toBeNull();
    expect(drawn.view.queryByText(/Critical path, ringed/)).toBeNull();
    drawn.view.unmount();
  });

  test('a loop of blockers leaves the switch unavailable, with the message naming one item beside it', async () => {
    const drawn = await draw({
      links: [
        { id: id(955), kind: 'blocks', sourceId: id(2), targetId: id(4) },
        { id: id(956), kind: 'blocks', sourceId: id(4), targetId: id(2) },
      ],
    });
    const switchButton = drawn.view.getByRole('button', { name: 'Critical path' });
    expect(switchButton.getAttribute('aria-disabled')).toBe('true');
    const message = drawn.view.getByText(/No critical path: WEB-2 is in a loop of blockers/);
    expect(switchButton.getAttribute('aria-describedby')).toBe(message.id);
    fireEvent.click(switchButton);
    await settle();
    expect(switchButton.getAttribute('aria-pressed')).toBe('false');
    drawn.view.unmount();
  });

  test('says there is no path yet when nothing dated is linked', async () => {
    const drawn = await draw();
    fireEvent.click(drawn.view.getByRole('button', { name: 'Critical path' }));
    await settle();
    expect(drawn.view.getByText(/No critical path yet/)).toBeTruthy();
    drawn.view.unmount();
  });

  test('on a phone no arrow is drawn and the list names the items that start before a blocker ends', async () => {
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
      const drawn = await draw({ links: LINKS });
      expect(drawn.view.container.querySelector('[data-timeline-arrows]')).toBeNull();
      expect(drawn.view.queryByRole('button', { name: 'Critical path' })).toBeNull();
      fireEvent.click(drawn.view.getByRole('button', { name: 'List' }));
      await settle();
      const list = present(drawn.view.container.querySelector<HTMLElement>('[data-timeline-list]'));
      const copy = present(list.querySelector<HTMLElement>(`[data-item-id="${id(5)}"]`));
      expect(copy.textContent).toContain('Starts before WEB-2 ends');
      expect(
        present(list.querySelector<HTMLElement>(`[data-item-id="${id(4)}"]`)).textContent,
      ).not.toContain('Starts before');
      drawn.view.unmount();
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', real);
    }
  });

  test('a card says what blocks an item, what it blocks, its slack and that it starts early', async () => {
    const drawn = await draw({ links: LINKS });
    fireEvent.click(drawn.view.getByRole('button', { name: 'Critical path' }));
    await settle();
    const early = present(rowNamed(drawn, /^WEB-5 /).querySelector('[data-timeline-bar]'));
    fireEvent.pointerEnter(early);
    await wait(400);
    const conflict = drawn.view.getByRole('tooltip').textContent;
    expect(conflict).toContain('Blocked by');
    expect(conflict).toContain('WEB-2');
    expect(conflict).toContain('Starts before WEB-2 ends. Nothing was moved');
    fireEvent.pointerLeave(early);
    const home = present(rowNamed(drawn, /^WEB-3 /).querySelector('[data-timeline-milestone]'));
    fireEvent.pointerEnter(home);
    await wait(400);
    const slack = drawn.view.getByRole('tooltip').textContent;
    expect(slack).toContain('Blocks');
    expect(slack).toContain('WEB-4');
    expect(slack).toContain('7 working days of slack');
    drawn.view.unmount();
  });

  test('an item that blocks one in another project is drawn with a stub leaving its bar', async () => {
    const drawn = await draw({
      links: [{ id: id(957), kind: 'blocks', sourceId: id(2), targetId: id(961) }],
      linkedItems: [
        {
          id: id(961),
          key: null,
          title: 'Press kit',
          state: 'open',
          startsOn: '2026-12-21',
          dueOn: '2026-12-23',
          projectId: id(701),
          projectName: 'Marketing',
          archived: false,
        },
      ],
    });
    expect(arrowsIn(drawn)).toEqual({ plain: 1 });
    expect(rowNamed(drawn, /^WEB-2 /).getAttribute('aria-label')).not.toContain('blocked by');
    drawn.view.unmount();
  });

  test('the Today flag sits on the day line, under the month’s', async () => {
    const drawn = await draw();
    const flag = present(drawn.view.container.querySelector('[data-timeline-today-flag]'));
    expect(flag.className).toContain('top-6');
    expect(flag.className).not.toContain('top-0');
    drawn.view.unmount();
  });
});

/** Runs `run` with a grid that has room (a screen's width and height) in place of jsdom's none. */
const withRoom = async (run: () => Promise<void>): Promise<void> => {
  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1_000,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 800,
  });
  try {
    await run();
  } finally {
    if (width === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    else Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    if (height === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    else Object.defineProperty(HTMLElement.prototype, 'clientHeight', height);
  }
};

describe('the Timeline’s words beside its bars and scale', () => {
  test('the words after a bar, a milestone and a stage stay clear of the sticky outline', async () => {
    await withRoom(async () => {
      const drawn = await draw();
      const notes = [...drawn.view.container.querySelectorAll('[data-timeline-note]')];
      // Wireframes' bar, Design review's milestone and the Design stage's span each say something after them.
      expect(notes.length).toBeGreaterThanOrEqual(3);
      for (const note of notes) {
        const inner = present(note.firstElementChild);
        expect(inner.className).toContain('sticky');
        expect((inner as HTMLElement).style.left).toContain('var(--timeline-outline)');
      }
      drawn.view.unmount();
    });
  });

  test('a scale tick whose words would run into the Today flag is left unlabelled, its line kept', async () => {
    await withRoom(async () => {
      const drawn = await draw();
      const grid = drawn.view.getByRole('treegrid', { name: 'Timeline of Website relaunch' });
      const flag = present(grid.querySelector('[data-timeline-today-flag]'));
      const ticks = [...(flag.parentElement?.querySelectorAll('span.top-6') ?? [])].filter(
        (each) => each !== flag,
      );
      expect(ticks.length).toBeGreaterThan(0);
      const labels = ticks.map((each) => each.textContent);
      expect(labels).toContain('Dec 6');
      expect(labels).not.toContain('Dec 13');
      expect(labels).toContain('');
      drawn.view.unmount();
    });
  });
});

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

  test('Left and Right move a focused leaf bar a day, Shift a week, Alt its due day alone; a container keeps walking the tree', async () => {
    const drawn = await draw();
    const copy = rowNamed(drawn, /^WEB-5 /);
    act(() => {
      copy.focus();
    });
    fireEvent.keyDown(copy, { key: 'ArrowRight' });
    fireEvent.keyDown(copy, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(copy, { key: 'ArrowRight', altKey: true });
    expect(drawn.changed).toEqual([
      { id: id(5), request: { dueOn: '2026-12-17' } },
      { id: id(5), request: { dueOn: '2026-12-09' } },
      { id: id(5), request: { dueOn: '2026-12-17' } },
    ]);
    // A dated leaf with a start moves both days; the stage and a branch (WEB-2 holds Home page) are not moved.
    const review = rowNamed(drawn, /^WEB-4 /);
    act(() => {
      review.focus();
    });
    drawn.changed.length = 0;
    const stage = rowNamed(drawn, /^Design,/);
    act(() => {
      stage.focus();
    });
    fireEvent.keyDown(stage, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(stage, { key: 'ArrowRight', shiftKey: true });
    expect(drawn.changed).toEqual([]);
    // WEB-2 has a child: its plain arrows fold, and Shift moves it a week with both its days.
    const branch = rowNamed(drawn, /^WEB-2 /);
    act(() => {
      branch.focus();
    });
    fireEvent.keyDown(branch, { key: 'ArrowRight', shiftKey: true });
    expect(drawn.changed).toEqual([
      { id: id(2), request: { startsOn: '2026-12-14', dueOn: '2026-12-22' } },
    ]);
    drawn.view.unmount();
  });

  test('a guest’s arrows move nothing, and an item with no day is left to the tree', async () => {
    const guest = await draw({ rights: { edit: false, containers: false } });
    const copy = rowNamed(guest, /^WEB-5 /);
    act(() => {
      copy.focus();
    });
    fireEvent.keyDown(copy, { key: 'ArrowRight' });
    expect(guest.changed).toEqual([]);
    guest.view.unmount();
    const member = await draw();
    const undated = rowNamed(member, /^WEB-8 /);
    act(() => {
      undated.focus();
    });
    fireEvent.keyDown(undated, { key: 'ArrowRight' });
    expect(member.changed).toEqual([]);
    member.view.unmount();
  });

  test('a bar dragged to other days writes both its days moved by them; a milestone moves its due day; a click still opens', async () => {
    const drawn = await draw();
    const day = perDayOf('week');
    const hold = (row: HTMLElement, selector: string, start: number): HTMLElement => {
      const bar = present(row.querySelector<HTMLElement>(selector));
      fireEvent.pointerDown(bar, { clientX: start, button: 0, pointerType: 'mouse' });
      return bar;
    };
    const carry = (to: number): void => {
      fireEvent(window, Object.assign(new Event('pointermove'), { clientX: to }));
    };
    const letGo = (at: number): void => {
      fireEvent(window, Object.assign(new Event('pointerup'), { clientX: at }));
    };
    const wireframes = hold(rowNamed(drawn, /^WEB-2 /), '[data-timeline-bar]', 200);
    carry(200 + day * 2.2);
    expect(wireframes.hasAttribute('data-dragging')).toBe(true);
    letGo(200 + day * 2.2);
    expect(drawn.changed).toEqual([
      { id: id(2), request: { startsOn: '2026-12-09', dueOn: '2026-12-17' } },
    ]);
    const review = hold(rowNamed(drawn, /^WEB-4 /), '[data-timeline-milestone]', 400);
    carry(400 - day * 3);
    letGo(400 - day * 3);
    expect(drawn.changed.at(-1)).toEqual({ id: id(4), request: { dueOn: '2026-12-15' } });
    // The click after a drag is not a press on the bar; one with no drag opens the item.
    fireEvent.click(review);
    expect(drawn.opened).toEqual([]);
    await wait(5);
    hold(rowNamed(drawn, /^WEB-4 /), '[data-timeline-milestone]', 400);
    letGo(401);
    fireEvent.click(review);
    expect(drawn.opened).toEqual([id(4)]);
    expect(drawn.changed).toHaveLength(2);
    drawn.view.unmount();
  });

  test('a guest’s bars are not dragged', async () => {
    const guest = await draw({ rights: { edit: false, containers: false } });
    const bar = present(
      rowNamed(guest, /^WEB-4 /).querySelector<HTMLElement>('[data-timeline-milestone]'),
    );
    fireEvent.pointerDown(bar, { clientX: 400, button: 0, pointerType: 'mouse' });
    fireEvent(window, Object.assign(new Event('pointermove'), { clientX: 700 }));
    fireEvent(window, Object.assign(new Event('pointerup'), { clientX: 700 }));
    expect(guest.changed).toEqual([]);
    expect(bar.hasAttribute('data-dragging')).toBe(false);
    guest.view.unmount();
  });

  test('a bar’s edge dragged writes that day alone, never past the other; the bar itself is not moved', async () => {
    const drawn = await draw();
    const day = perDayOf('week');
    const wireframes = rowNamed(drawn, /^WEB-2 /);
    const bar = present(wireframes.querySelector<HTMLElement>('[data-timeline-bar]'));
    const edge = (side: string): HTMLElement =>
      present(wireframes.querySelector<HTMLElement>(`[data-timeline-edge="${side}"]`));
    const carry = (type: string, to: number): void => {
      fireEvent(window, Object.assign(new Event(type), { clientX: to }));
    };
    fireEvent.pointerDown(edge('start'), { clientX: 300, button: 0, pointerType: 'mouse' });
    carry('pointermove', 300 - day * 3);
    expect(bar.getAttribute('data-resizing')).toBe('start');
    expect(bar.hasAttribute('data-dragging')).toBe(false);
    expect(document.querySelector('[data-timeline-resize]')?.textContent).toBe(
      'Dec 4 – Dec 15 · 12 days',
    );
    carry('pointerup', 300 - day * 3);
    expect(drawn.changed).toEqual([{ id: id(2), request: { startsOn: '2026-12-04' } }]);
    // The due day dragged far before the start stops on it: a bar of one day. No click comes between, so nothing waits.
    fireEvent.pointerDown(edge('end'), { clientX: 300, button: 0, pointerType: 'mouse' });
    carry('pointermove', 300 - day * 30);
    carry('pointerup', 300 - day * 30);
    expect(drawn.changed.at(-1)).toEqual({ id: id(2), request: { dueOn: '2026-12-07' } });
    // A touch on an edge is the grid's scroll, and starts nothing.
    fireEvent.pointerDown(edge('end'), { clientX: 300, button: 0, pointerType: 'touch' });
    carry('pointermove', 400);
    carry('pointerup', 400);
    expect(drawn.changed).toHaveLength(2);
    expect(bar.hasAttribute('data-resizing')).toBe(false);
    drawn.view.unmount();
  });

  test('only a member’s bar of two real days, wide enough to keep a middle, has edges', async () => {
    const short = anItem(9, {
      parentId: id(1),
      depth: 2,
      title: 'One day',
      startsOn: '2026-12-10',
      dueOn: '2026-12-10',
    });
    const items = [...ITEMS, short];
    const drawn = await draw({ items, allItems: items });
    const edgesOf = (name: RegExp): number =>
      rowNamed(drawn, name).querySelectorAll('[data-timeline-edge]').length;
    expect(edgesOf(/^WEB-2 /)).toBe(2);
    // A milestone, an assumed start, an open end, a stage's span and a bar of one day have none.
    expect(edgesOf(/^WEB-4 /)).toBe(0);
    expect(edgesOf(/^WEB-5 /)).toBe(0);
    expect(edgesOf(/^WEB-6 /)).toBe(0);
    expect(edgesOf(/^Design,/)).toBe(0);
    expect(edgesOf(/^WEB-9 /)).toBe(0);
    drawn.view.unmount();
    const guest = await draw({ rights: { edit: false, containers: false } });
    expect(guest.view.container.querySelector('[data-timeline-edge]')).toBeNull();
    guest.view.unmount();
  });

  test('Ctrl or ⌘ with Left and Right moves a focused bar’s start alone, Shift a week; the browser’s Back is held, for Alt too', async () => {
    const drawn = await draw();
    const press = (row: HTMLElement, init: Record<string, unknown>): boolean => {
      act(() => {
        row.focus();
      });
      const event = createEvent.keyDown(row, init);
      fireEvent(row, event);
      return event.defaultPrevented;
    };
    const open = rowNamed(drawn, /^WEB-6 /);
    expect(press(open, { key: 'ArrowRight', ctrlKey: true })).toBe(true);
    // WEB-2 has a child: ⌘ moves it as Shift and Alt do, and the start stops on the due day.
    const branch = rowNamed(drawn, /^WEB-2 /);
    expect(press(branch, { key: 'ArrowLeft', metaKey: true, shiftKey: true })).toBe(true);
    expect(press(branch, { key: 'ArrowRight', metaKey: true, shiftKey: true })).toBe(true);
    expect(drawn.changed).toEqual([
      { id: id(6), request: { startsOn: '2026-12-15' } },
      { id: id(2), request: { startsOn: '2026-11-30' } },
      { id: id(2), request: { startsOn: '2026-12-14' } },
    ]);
    // No start to move: nothing is written, and ⌘ ← does not leave the page. ⌘ ⌥ is the browser's.
    const assumed = rowNamed(drawn, /^WEB-5 /);
    expect(press(assumed, { key: 'ArrowLeft', metaKey: true })).toBe(true);
    expect(press(assumed, { key: 'ArrowLeft', metaKey: true, altKey: true })).toBe(false);
    // No due day to move: Alt ← writes nothing and, being Back on Windows and Linux, stays on the page too.
    expect(press(open, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(drawn.changed).toHaveLength(3);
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

  test('a tray row whose title is cut off says the whole title in a tip, and one that fits says nothing', async () => {
    const drawn = await draw({}, 'saved-view-1');
    fireEvent.click(drawn.view.getByRole('button', { name: /^No dates/ }));
    await settle();
    const tray = drawn.view.getByRole('complementary', { name: /No dates/ });
    const row = present(tray.querySelector<HTMLElement>('[data-tray-item]'));
    const words = present(row.querySelector<HTMLElement>('.truncate'));
    const title = words.textContent;
    // No stylesheet in the test's DOM: the ellipsis and the widths are what the browser would say.
    words.style.textOverflow = 'ellipsis';
    Object.defineProperty(words, 'scrollWidth', { configurable: true, value: 100 });
    Object.defineProperty(words, 'clientWidth', { configurable: true, value: 100 });
    act(() => {
      row.focus();
    });
    await wait(600);
    expect(drawn.view.queryByRole('tooltip')).toBeNull();
    act(() => {
      row.blur();
    });
    Object.defineProperty(words, 'scrollWidth', { configurable: true, value: 180 });
    act(() => {
      row.focus();
    });
    expect((await drawn.view.findByRole('tooltip')).textContent).toBe(title);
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
      // A finger scrolls the chart: no bar offers its edges.
      expect(drawn.view.container.querySelector('[data-timeline-edge]')).toBeNull();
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

  test('T shows today; with single keys off (D-453) it does nothing', async () => {
    const pressT = async (storage?: ClientStorage): Promise<number> => {
      const drawn = await draw({}, undefined, storage);
      const grid = drawn.view.getByRole('treegrid');
      let scrolled = 0;
      grid.scrollTo = (): void => {
        scrolled += 1;
      };
      fireEvent.keyDown(grid, { key: 't' });
      drawn.view.unmount();
      return scrolled;
    };
    expect(await pressT()).toBe(1);
    const off = memoryStorage();
    off.setItem(singleKeysKey(IDS.me), 'off');
    expect(await pressT(off)).toBe(0);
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

describe('the Timeline’s context menu (D-417)', () => {
  /** The open menu's entries, by their words alone. */
  const entriesOf = (menu: HTMLElement): string[] =>
    [...menu.querySelectorAll('[role^="menuitem"]')].map((entry) => {
      const words = entry.getAttribute('aria-labelledby');
      return ((words === null ? null : document.getElementById(words)) ?? entry).textContent.trim();
    });

  test('a right click on an item’s bar or row opens its menu, with no Delete; a stage’s row keeps the browser’s', async () => {
    const drawn = await draw();
    const row = rowNamed(drawn, /^WEB-2 /);
    const bar = present(row.querySelector('[data-timeline-bar]'));
    expect(fireEvent.contextMenu(bar, { clientX: 300, clientY: 120 })).toBe(false);
    const menu = await drawn.view.findByRole('menu', { name: 'More for WEB-2' });
    expect(entriesOf(menu)).toEqual([
      'Open',
      'Assign to me',
      'Change due date',
      'Copy ID',
      'Copy link',
      'Add sub-item',
      'Move to stage…',
      'Move up',
      'Move down',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open' }));
    await settle();
    expect(drawn.opened).toEqual([id(2)]);

    expect(fireEvent.contextMenu(rowNamed(drawn, /^Design,/), { clientX: 30, clientY: 40 })).toBe(
      true,
    );
    expect(drawn.view.queryByRole('menu')).toBeNull();
    drawn.view.unmount();
  });

  test('Shift+F10 on a focused item’s row opens it; Escape gives the focus back to the row; a stage’s row opens none', async () => {
    const drawn = await draw();
    const row = rowNamed(drawn, /^WEB-4 /);
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
    const menu = await drawn.view.findByRole('menu', { name: 'More for WEB-4' });
    fireEvent.keyDown(menu, { key: 'Escape' });
    await wait(20);
    expect(drawn.view.queryByRole('menu')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^WEB-4 /);

    const stage = rowNamed(drawn, /^Design,/);
    act(() => {
      stage.focus();
    });
    fireEvent.keyDown(stage, { key: 'ContextMenu' });
    await settle();
    expect(drawn.view.queryByRole('menu')).toBeNull();
    drawn.view.unmount();
  });

  test('Copy link copies the item’s address; Move to stage… moves it, as the List’s does', async () => {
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
    const drawn = await draw();
    fireEvent.contextMenu(rowNamed(drawn, /^WEB-4 /), { clientX: 30, clientY: 40 });
    const menu = await drawn.view.findByRole('menu', { name: 'More for WEB-4' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy link' }));
    await settle();
    expect(copied.at(-1)).toContain(`item=${id(4)}`);

    fireEvent.contextMenu(rowNamed(drawn, /^WEB-4 /), { clientX: 30, clientY: 40 });
    const again = await drawn.view.findByRole('menu', { name: 'More for WEB-4' });
    fireEvent.click(within(again).getByRole('menuitem', { name: 'Move to stage…' }));
    const places = await drawn.view.findByRole('listbox', { name: 'Move to stage…' });
    fireEvent.click(within(places).getByRole('option', { name: /No stage/ }));
    await settle();
    expect(drawn.changed.at(-1)).toMatchObject({ id: id(4), request: { parentId: null } });
    drawn.view.unmount();
  });

  test('a guest is offered Open, Copy ID and Copy link alone', async () => {
    const drawn = await draw({ rights: { edit: false, containers: false } });
    fireEvent.contextMenu(rowNamed(drawn, /^WEB-4 /), { clientX: 30, clientY: 40 });
    expect(entriesOf(await drawn.view.findByRole('menu', { name: 'More for WEB-4' }))).toEqual([
      'Open',
      'Copy ID',
      'Copy link',
    ]);
    drawn.view.unmount();
  });
});
