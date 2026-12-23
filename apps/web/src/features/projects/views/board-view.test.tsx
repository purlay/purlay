/**
 * A project's Board as the approved design draws it (2026-11-30): a column per status, headed by its name and count; a card
 * per item that is not a stage, by due date, with its key, what it is in, its priority when high or urgent, its due day, its
 * sub-items done, its comments and its assignee; moved by its menu or a number key, walked by the arrows, opened by Enter.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  ProjectDetail,
  SavedViewDensity,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import { useEffect, useState } from 'react';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { WorkToaster } from '../parts/work-toast';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import BoardView from './board-view';
import { cardOptionsKey, writeCardOptions } from '../parts/card-options';
import { hiddenOf, stateOfDefinition } from './view-state';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import type { ChangeEnd, ProjectViewProps, ProjectWork, WorkActions } from './project-views';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const id = (n: number): string => `0199155c-${(0x9000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
const STAGE_TYPE = id(900);
const TASK_TYPE = id(901);
const TODO = id(800);
const DOING = id(801);
const DONE = id(802);
/** A status someone else added since the board was drawn. */
const REVIEW = {
  id: id(803),
  name: 'Review',
  position: 3,
  category: 'open',
  tone: 'violet',
  glyph: 'three_quarters',
  wipLimit: null,
  wipMode: 'soft',
} as const;

const PROJECT: ProjectDetail = {
  id: id(700),
  name: 'Yeni şube açılışı',
  key: 'IZM',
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
  itemCounts: { total: 5, open: 4, done: 1, finishedAt: null },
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
  anItem(1, { typeId: STAGE_TYPE, title: 'Kira ve tadilat' }),
  anItem(14, {
    parentId: id(1),
    depth: 2,
    title: 'Tadilat firması seçimi',
    priority: 'high',
    commentCount: 4,
    dueOn: '2026-11-18',
    assigneeId: IDS.alice,
  }),
  anItem(15, {
    parentId: id(14),
    depth: 3,
    title: 'Üç teklifin karşılaştırması',
    state: 'done',
    statusId: DONE,
  }),
  anItem(16, {
    parentId: id(14),
    depth: 3,
    title: 'Referans ziyareti',
    statusId: DOING,
    dueOn: '2026-12-24',
  }),
  anItem(19, {
    parentId: id(1),
    depth: 2,
    title: 'Elektrik projesi',
    priority: 'urgent',
    dueOn: '2026-12-02',
  }),
];

const draw = async (
  over: Partial<ProjectWork> = {},
  api: Partial<Api> = {},
  extra: Partial<WorkActions> = {},
  sort: ProjectViewProps['view']['sort'] = [{ key: 'created', dir: 'asc' }],
  hidden?: ReadonlySet<string>,
  density?: SavedViewDensity,
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  changes: UpdateWorkItemRequest[];
  opened: string[];
  /** The cards the screen was told are back in place. */
  movedBack: string[];
  /** The cards whose refusal line was closed. */
  dismissed: string[];
  /** How each change ends, as the server will say: called by the test. */
  ends: ((end: ChangeEnd) => void)[];
  /** Changes the screen's work from elsewhere while the board is drawn, as the server's push would. */
  elsewhere: (change: (work: ProjectWork) => ProjectWork) => void;
}> => {
  const changes: UpdateWorkItemRequest[] = [];
  const ends: ((end: ChangeEnd) => void)[] = [];
  const opened: string[] = [];
  const movedBack: string[] = [];
  const dismissed: string[] = [];
  const work: ProjectWork = {
    project: PROJECT,
    items: ITEMS,
    allItems: ITEMS,
    members: [
      { user: ALICE, role: 'member', joinedAt: '2026-01-01T00:00:00.000Z' },
    ] as unknown as ProjectWork['members'],
    today: '2026-11-30',
    rights: { edit: true, containers: true },
    notes: new Map(),
    movingBack: new Set(),
    // The Board changes items through the screen's `actions.change`, never through these directly.
    changes: {
      change: () => new Promise(() => undefined),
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
    change: (_item, _shown, request, then) => {
      changes.push(request);
      ends.push(then ?? ((): void => undefined));
    },
    movedBack: (itemId) => {
      movedBack.push(itemId);
    },
    dismissNote: (itemId) => {
      dismissed.push(itemId);
    },
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    focusItem: { current: null },
    ...extra,
  };
  // The screen's work, held as the screen holds it: a change from elsewhere (another person, the socket) draws the board anew.
  const live: { set?: (next: (work: ProjectWork) => ProjectWork) => void } = {};
  // Held once, as the screen holds it: a new view on every drawing would draw every card again and hide what a card misses.
  const shown: ProjectViewProps['view'] = {
    grouping: null,
    sort,
    openId: null,
    ...(hidden === undefined ? {} : { hidden }),
    ...(density === undefined ? {} : { density }),
  };
  const Screen = (): React.JSX.Element => {
    const [now, setNow] = useState(work);
    useEffect(() => {
      live.set = setNow;
    }, []);
    return (
      <BoardView
        work={now}
        view={shown}
        actions={actions}
        items={now.items}
        label="Yeni şube açılışı"
      />
    );
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Screen />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi(api) },
  );
  await settle();
  const elsewhere = (change: (work: ProjectWork) => ProjectWork): void => {
    act(() => {
      live.set?.(change);
    });
  };
  return { view, changes, opened, movedBack, dismissed, ends, elsewhere };
};

/** An item given a new title from elsewhere. */
const retitled =
  (number: number, title: string) =>
  (work: ProjectWork): ProjectWork => {
    const items = work.items.map((item) => (item.number === number ? { ...item, title } : item));
    return { ...work, items, allItems: items };
  };

const columns = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement[] => [
  ...view.container.querySelectorAll<HTMLElement>('section[data-board-column]'),
];

const card = (view: Awaited<ReturnType<typeof renderApp>>, key: string): HTMLElement =>
  view.getByRole('listitem', { name: new RegExp(`^${key} `) });

/** A card under the pointer: its quick buttons and its pickers are drawn for it alone (D-394). */
const hovered = async (
  view: Awaited<ReturnType<typeof renderApp>>,
  key: string,
): Promise<HTMLElement> => {
  await person().hover(card(view, key));
  return card(view, key);
};

describe('the board', () => {
  test('a column per status, named with its count; a stage has no card; cards by due date', async () => {
    const { view } = await draw();
    expect(columns(view).map((column) => column.getAttribute('aria-label'))).toEqual([
      'To do, 2 items',
      'In progress, 1 item',
      'Done, 1 item',
    ]);
    expect(view.queryByRole('listitem', { name: /Kira ve tadilat$/ })).toBeNull();
    const [first] = columns(view);
    if (first === undefined) throw new Error('no column');
    expect(
      within(first)
        .getAllByRole('listitem')
        .map((each) => each.getAttribute('aria-label')),
    ).toEqual([
      // Its name says its status, who has it and when it is due, as the card shows them (D-394).
      'IZM-14 Tadilat firması seçimi, To do, assigned to Alice, due Nov 18, 12 days late',
      'IZM-19 Elektrik projesi, To do, due Dec 2',
    ]);
  });

  test('a column’s menu adds an item there; a reader’s holds Collapse column alone, a view choice of their own (triage C12)', async () => {
    const { view } = await draw();
    const [first] = columns(view);
    if (first === undefined) throw new Error('no column');
    await person().click(within(first).getByRole('button', { name: 'More for To do' }));
    await person().click(await view.findByRole('menuitem', { name: 'Add item here' }));
    expect(await within(first).findByRole('textbox')).toBeDefined();
    view.unmount();
    const reader = await draw({ rights: { edit: false, containers: false } });
    const [column] = columns(reader.view);
    if (column === undefined) throw new Error('no column');
    expect(within(column).queryByRole('button', { name: 'Add an item to To do' })).toBeNull();
    await person().click(within(column).getByRole('button', { name: 'More for To do' }));
    const menu = await reader.view.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Collapse column']);
    reader.view.unmount();
  });

  test('a card says its key, what it is in, its priority when high or urgent, its due day, sub-items, comments and assignee', async () => {
    // What a card is in shows when it is spacious (Board design v1).
    const { view } = await draw(
      {},
      {},
      {},
      [{ key: 'created', dir: 'asc' }],
      undefined,
      'spacious',
    );
    const task = card(view, 'IZM-14');
    expect(task.textContent).toContain('IZM-14');
    // A task is in its stage; a sub-item is in its task, by key.
    expect(task.textContent).toContain('Kira ve tadilat');
    expect(card(view, 'IZM-16').textContent).toContain('in IZM-14 Tadilat firması seçimi');
    expect(task.textContent).toContain('High');
    expect(card(view, 'IZM-19').textContent).toContain('Urgent');
    // Urgent is the solid red badge the List draws (D-390).
    expect(within(card(view, 'IZM-19')).getByText('Urgent').className.split(' ')).toContain(
      'bg-solid-red-bg',
    );
    // Low, medium and none draw no tag on a card.
    expect(card(view, 'IZM-16').textContent).not.toMatch(/Urgent|High|Medium|Low/);
    expect(within(task).getByTitle('1 of 2 sub-items done').textContent).toBe('1/2');
    expect(within(task).getByTitle('4 comments').textContent).toBe('4');
    expect(within(task).getByRole('img', { name: 'Alice' })).toBeDefined();
    // Past its due day and open: the day is the warning's red.
    expect(within(task).getByText('Nov 18').className).toContain('text-pill-red-ink');
  });

  test('from the keyboard: Enter opens, the arrows walk the cards, a number moves the card to that status', async () => {
    const { view, changes, opened } = await draw();
    const task = card(view, 'IZM-14');
    expect(task.tabIndex).toBe(0);
    act(() => {
      task.focus();
    });
    await person().keyboard('{Enter}');
    expect(opened).toEqual([id(14)]);
    await person().keyboard('{ArrowDown}');
    expect(document.activeElement === card(view, 'IZM-19')).toBe(true);
    await person().keyboard('{ArrowRight}');
    expect(document.activeElement === card(view, 'IZM-16')).toBe(true);
    await person().keyboard('3');
    expect(changes).toEqual([{ status: DONE }]);
  });

  test('its menu moves it: the statuses with their number keys, the one it is in checked', async () => {
    const { view, changes } = await draw();
    await person().click(
      within(card(view, 'IZM-19')).getByRole('button', { name: 'More for IZM-19' }),
    );
    const choices = view.getAllByRole('menuitemradio');
    expect(
      choices.map((choice) => [choice.textContent, choice.getAttribute('aria-checked')]),
    ).toEqual([
      ['To do', 'true'],
      ['In progress2', 'false'],
      ['Done3', 'false'],
    ]);
    await person().click(view.getByRole('menuitemradio', { name: /^In progress/ }));
    expect(changes).toEqual([{ status: DOING }]);
  });

  test('a move is said moved, with Undo, only once the server took it; Undo puts it back', async () => {
    const { view, changes, ends } = await draw();
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('2');
    expect(changes).toEqual([{ status: DOING }]);
    // Sent, not answered yet: nothing says it moved.
    expect(view.queryByText('Moved IZM-19 to In progress')).toBeNull();
    act(() => {
      ends[0]?.('accepted');
    });
    await settle();
    expect(view.getByText('Moved IZM-19 to In progress')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    expect(changes).toEqual([{ status: DOING }, { status: TODO }]);
  });

  test('a task with open sub-items dropped on Done: no success is said, only the refusal', async () => {
    const { view, changes, ends } = await draw();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    await person().keyboard('3');
    expect(changes).toEqual([{ status: DONE }]);
    act(() => {
      ends[0]?.('refused');
    });
    await settle();
    expect(view.queryByText(/^Moved IZM-14/)).toBeNull();
    expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  test('a card moved from the keys and refused takes the focus back, once it is drawn again where it was', async () => {
    const { view, ends } = await draw();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    await person().keyboard('3');
    // Drawn anew in Done and back, the card's element went: the focus was left on the page.
    act(() => {
      card(view, 'IZM-14').blur();
    });
    expect(document.activeElement === document.body).toBe(true);
    act(() => {
      ends[0]?.('refused');
    });
    await settle();
    expect(document.activeElement === card(view, 'IZM-14')).toBe(true);
  });

  test('a refused move leaves the focus where the person took it meanwhile', async () => {
    const { view, ends } = await draw();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    await person().keyboard('3');
    await person().keyboard('{ArrowDown}');
    const elsewhere = document.activeElement;
    expect(elsewhere === card(view, 'IZM-14')).toBe(false);
    act(() => {
      ends[0]?.('refused');
    });
    await settle();
    expect(document.activeElement === elsewhere).toBe(true);
  });

  test('a refused move says why, once, as the card goes back', async () => {
    const { view } = await draw({
      movingBack: new Set([id(19)]),
      notes: new Map([
        [id(19), { words: 'IZM-19 can’t be done yet: 2 sub-items are open.', refused: true }],
      ]),
    });
    expect(view.getAllByText('IZM-19 can’t be done yet: 2 sub-items are open.').length).toBe(2);
  });

  test('a refused move says why under reduced motion too, where no card slides back', async () => {
    // With less motion the screen plays no move back (`useOptimisticChanges`), so nothing is moving back: the refusal alone.
    const { view } = await draw({
      movingBack: new Set(),
      notes: new Map([
        [id(19), { words: 'IZM-19 can’t be done yet: 3 sub-items are open.', refused: true }],
      ]),
    });
    const toasts = view.container.ownerDocument.querySelector<HTMLElement>('[aria-live="polite"]');
    expect(toasts?.textContent).toContain('IZM-19 can’t be done yet: 3 sub-items are open.');
  });

  test('what is typed while a card saves is kept, and sent with the next Enter (G0c CO-P1)', async () => {
    const made: string[] = [];
    const parents: (string | undefined)[] = [];
    const answers: (() => void)[] = [];
    const { view } = await draw(
      {},
      {
        createWorkItem: (_workspace, input) => {
          made.push(input.title);
          parents.push(input.parentId);
          return new Promise((resolve) =>
            answers.push(() => {
              resolve({ title: input.title } as Awaited<ReturnType<Api['createWorkItem']>>);
            }),
          );
        },
      },
    );
    await person().click(view.getByRole('button', { name: 'Add an item to To do' }));
    const field = view.getByRole('textbox', { name: 'New item title' }) as HTMLInputElement;
    await person().keyboard('Teklif{Enter}Kilo');
    await settle();
    expect(field.value).toBe('Kilo');
    await person().keyboard('{Enter}November');
    await settle();
    expect(made).toEqual(['Teklif', 'Kilo']);
    // A card lands in the current stage, as New item does, not loose at the project's top (G0c CO-P1).
    expect(parents).toEqual([id(1), id(1)]);
    await act(async () => {
      for (const answer of answers) answer();
      await Promise.resolve();
    });
    await settle();
    expect(field.value).toBe('November');
  });

  test('a column’s line stays open while its card saves, so a refused title comes back to it (G0c CO-P1)', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    const { view } = await draw(
      {},
      {
        createWorkItem: () =>
          new Promise((resolve, reject) =>
            answers.push((ok) => {
              if (ok) resolve({} as Awaited<ReturnType<Api['createWorkItem']>>);
              else reject(new ApiError(0, 'NETWORK', 'offline'));
            }),
          ),
      },
    );
    await person().click(view.getByRole('button', { name: 'Add an item to To do' }));
    await person().keyboard('Teklif{Enter}');
    // The person clicks elsewhere while it saves.
    act(() => {
      view.getByRole('textbox', { name: 'New item title' }).blur();
    });
    await settle();
    await act(async () => {
      answers[0]?.(false);
      await Promise.resolve();
    });
    await settle();
    const field = view.getByRole('textbox', { name: 'New item title' }) as HTMLInputElement;
    expect(field.value).toBe('Teklif');
  });
});

describe('a column’s heading', () => {
  test('says how many of its cards are late and the time they are estimated at, and nothing of either when there is none', async () => {
    const { view } = await draw({
      items: ITEMS.map((item) =>
        item.id === id(19)
          ? { ...item, estimateMinutes: 90 }
          : item.id === id(14)
            ? { ...item, estimateMinutes: 60 }
            : item,
      ),
    });
    const [todo, doing] = columns(view);
    if (todo === undefined || doing === undefined) throw new Error('no column');
    const header = todo.querySelector('header');
    const quiet = doing.querySelector('header');
    if (header === null || quiet === null) throw new Error('no heading');
    // The late ones as a mark and a number, whatever the language's word; the sentence for a screen reader.
    const late = within(header).getByTitle('1 overdue card');
    expect(late.querySelector('[aria-hidden="true"]')?.textContent).toBe('1');
    expect(within(late).getByText('1 overdue card')).toBeDefined();
    // Short in the heading, exact in its title.
    const estimate = within(header).getByTitle('Estimated at 2h 30m in all');
    expect(estimate.querySelector('span[aria-hidden="true"]')?.textContent).toBe('2.5h');
    expect(within(estimate).getByText('Estimated at 2h 30m in all')).toBeDefined();
    expect(within(quiet).queryByTitle(/overdue/)).toBeNull();
    expect(within(quiet).queryByTitle(/^Estimated/)).toBeNull();
  });
});

describe('a saved view on the Board', () => {
  test('one that hides `due`, the List’s key, hides the date on every card, and nothing else', async () => {
    const state = stateOfDefinition({ v: 1, fields: { hidden: ['due'] } });
    const { view } = await draw(
      {},
      {},
      {},
      [{ key: 'created', dir: 'asc' }],
      new Set(hiddenOf(state)),
    );
    const task = card(view, 'IZM-14');
    expect(task.textContent).not.toContain('Nov 18');
    expect(card(view, 'IZM-19').textContent).not.toContain('Dec 2');
    // The rest of the card is as it was.
    expect(within(task).getByTitle('4 comments')).toBeDefined();
    expect(within(task).getByRole('img', { name: 'Alice' })).toBeDefined();
    expect(task.textContent).toContain('High');
  });
});

describe('a card carried by the pointer', () => {
  const press = (target: HTMLElement, x: number, y: number): void => {
    fireEvent.pointerDown(target, { button: 0, pointerType: 'mouse', clientX: x, clientY: y });
  };
  const carry = (x: number, y: number): void => {
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    });
  };

  test('lifts straight and flat: larger and raised, never turned, and the carried card says what the card says', async () => {
    const blocker = { id: id(19), key: 'IZM-19', title: 'Elektrik projesi', project: null };
    const { view } = await draw({
      blockedBy: new Map([[id(14), { count: 1, first: blocker, names: [blocker] }]]),
    });
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    carry(120, 80);
    const lifted = view.container.querySelector<HTMLElement>('[data-lifted-card]');
    if (lifted === null) throw new Error('nothing carried');
    expect(lifted.style.transform).toContain('translate(');
    expect(lifted.style.transform).not.toMatch(/rotate|skew/);
    // The carried card is the card picked up: its blocked chip goes with it.
    expect(lifted.textContent).toContain('Blocked');
    // Raised on the lift shadow, not the resting card's.
    expect(lifted.querySelector('.shadow-lift')).not.toBeNull();
    expect(lifted.querySelector('.shadow-work-card')).toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(view.container.querySelector('[data-lifted-card]')).toBeNull();
  });

  test('picked up and put back with Escape, the other cards keep their quick actions’ strip, hidden while it is carried', async () => {
    const { view } = await draw();
    const strip = card(view, 'IZM-19').querySelector('[data-card-toolbar]');
    if (strip === null) throw new Error('no quick actions');
    const board = view.getByRole('region', { name: 'Yeni şube açılışı' });
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    // Not drawn anew for every card at the pickup, which on a column of a hundred cards held the page for half a second: the
    // same strip, out of sight while the board carries a card, as it was taken away before.
    expect(card(view, 'IZM-19').querySelector('[data-card-toolbar]')).toBe(strip);
    expect(board.hasAttribute('data-board-dragging')).toBe(true);
    expect(strip.className).toContain('in-data-board-dragging:invisible');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(card(view, 'IZM-19').querySelector('[data-card-toolbar]')).toBe(strip);
    expect(board.hasAttribute('data-board-dragging')).toBe(false);
  });

  test('the carried card is drawn in a layer that is always there: the columns’ row keeps its place among its siblings', async () => {
    const { view } = await draw();
    const row = view.container.querySelector('[data-board-row]');
    if (row === null) throw new Error('no row of columns');
    const after = row.nextElementSibling;
    // Picked up and put back, nothing is added beside the row or taken from beside it: a row that stopped being its board's
    // last child had every card's style worked out again, on a column of a hundred cards at each pickup and drop (D-369).
    expect(after).not.toBeNull();
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    expect(row.nextElementSibling).toBe(after);
    expect(after?.querySelector('[data-lifted-card]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(row.nextElementSibling).toBe(after);
    expect(view.container.querySelector('[data-lifted-card]')).toBeNull();
  });

  // A card is drawn again only when its own state or the board's inputs change (`CardSlot`): what changes elsewhere while a
  // card is carried must still reach every card, the one carried too, and the cards must still act on the board as it is.
  test('a change from elsewhere during a drag reaches the resting card and the carried one, and outlasts Escape', async () => {
    const { view, opened, elsewhere } = await draw();
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    expect(view.container.querySelector('[data-lifted-card]')).not.toBeNull();
    // The card left behind in its column fades while it is carried and comes back when it is put back.
    expect(card(view, 'IZM-14').style.opacity).not.toBe('');
    elsewhere(retitled(19, 'Uzaktan değişti ğüşiöç İı'));
    elsewhere(retitled(14, 'Taşınan değişti'));
    expect(card(view, 'IZM-19').getAttribute('aria-label')).toContain('Uzaktan değişti ğüşiöç İı');
    expect(card(view, 'IZM-19').textContent).toContain('Uzaktan değişti ğüşiöç İı');
    expect(view.container.querySelector('[data-lifted-card]')?.textContent).toContain(
      'Taşınan değişti',
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(card(view, 'IZM-14').textContent).toContain('Taşınan değişti');
    expect(card(view, 'IZM-14').style.opacity).toBe('');
    expect(
      within(card(view, 'IZM-19')).getByRole('toolbar', { name: 'Quick actions for IZM-19' }),
    ).toBeDefined();
    elsewhere(retitled(19, 'Sonra yine değişti'));
    expect(card(view, 'IZM-19').textContent).toContain('Sonra yine değişti');
    // The first click after a drag is the drag's own and opens nothing; the next opens the card it is on.
    fireEvent.click(card(view, 'IZM-19'));
    fireEvent.click(card(view, 'IZM-19'));
    expect(opened).toEqual([id(19)]);
  });

  test('a note from elsewhere during a drag reaches a card that did not change itself', async () => {
    const { view, elsewhere } = await draw();
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    elsewhere((work) => ({
      ...work,
      notes: new Map([[id(19), { words: 'IZM-19 bekliyor: güncel iş açık.', refused: true }]]),
    }));
    expect(card(view, 'IZM-19').textContent).toContain('IZM-19 bekliyor: güncel iş açık.');
  });

  test('a change from elsewhere moves nothing between cards: the hovered card keeps its pickers, the others their strip', async () => {
    const { view, elsewhere } = await draw();
    await person().hover(card(view, 'IZM-19'));
    expect(within(card(view, 'IZM-19')).getByRole('button', { name: /^Due date/ })).toBeDefined();
    await person().hover(card(view, 'IZM-14'));
    expect(within(card(view, 'IZM-19')).queryByRole('button', { name: /^Due date/ })).toBeNull();
    elsewhere(retitled(19, 'Başka'));
    const strip = within(card(view, 'IZM-19')).getByRole('toolbar');
    expect(
      within(strip)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['More for IZM-19']);
  });

  test('the chosen cards stay chosen, and only they, across a change from elsewhere', async () => {
    const { view, elsewhere } = await draw();
    const choose = async (key: string): Promise<void> => {
      await person().hover(card(view, key));
      const box = within(card(view, key)).getAllByRole('checkbox')[0];
      if (box === undefined) throw new Error(`no choose box on ${key}`);
      await person().click(box);
    };
    await choose('IZM-19');
    expect(card(view, 'IZM-19').getAttribute('aria-label')).toContain('selected');
    expect(card(view, 'IZM-14').getAttribute('aria-label')).not.toContain('selected');
    // The second is chosen while choosing is already on: only its own state changes.
    await choose('IZM-14');
    expect(card(view, 'IZM-14').getAttribute('aria-label')).toContain('selected');
    elsewhere(retitled(14, 'Değişti'));
    expect(card(view, 'IZM-19').getAttribute('aria-label')).toContain('selected');
    expect(card(view, 'IZM-14').getAttribute('aria-label')).toContain('selected');
  });

  test('after a change from elsewhere the keys walk the cards as they are, and a number key moves the focused one', async () => {
    const { view, changes, elsewhere } = await draw();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    elsewhere(retitled(19, 'Yeni ad'));
    fireEvent.keyDown(card(view, 'IZM-14'), { key: 'ArrowDown' });
    expectFocusOn(card(view, 'IZM-19'));
    expect(card(view, 'IZM-19').getAttribute('tabindex')).toBe('0');
    expect(card(view, 'IZM-14').getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(card(view, 'IZM-19'), { key: '2' });
    expect(changes).toHaveLength(1);
    // Moved by its key, it settles into its new place; its menu, opened from the keys, marks it as the one the menu is for.
    expect(card(view, 'IZM-19').className).toContain('animate-card-settle');
    expect(card(view, 'IZM-19').hasAttribute('data-menu-for')).toBe(false);
    await person().keyboard('{Shift>}{F10}{/Shift}');
    expect(await view.findByRole('menu')).toBeDefined();
    expect(card(view, 'IZM-19').hasAttribute('data-menu-for')).toBe(true);
  });

  test('the whole well under it is the drop target: its hue’s tint in place of the ground, inside the opaque focus ring (D-418)', async () => {
    const { view } = await draw();
    const wells = [...view.container.querySelectorAll<HTMLElement>('section[data-board-column]')];
    // Side by side, 300 apart, as the board lays them out.
    wells.forEach((well, index) => {
      well.getBoundingClientRect = (): DOMRect => new DOMRect(index * 300, 0, 280, 600);
    });
    const home = card(view, 'IZM-14').closest('section');
    const target = wells.find((well) => well !== home);
    if (target === undefined) throw new Error('one column only');
    const x = wells.indexOf(target) * 300 + 4;
    press(card(view, 'IZM-14'), 40, 20);
    carry(60, 40);
    // Over the well's own padding, beside its cards: the well still takes the card.
    carry(x, 590);
    expect(target.className).toContain('outline-work-focus');
    expect(target.className).not.toContain('outline-drop-edge');
    // The drop target wears its hue's tint instead of the well's ground, never both (D-421).
    expect(target.className).not.toContain('bg-board-well');
    expect(target.className.match(/\bbg-board-tint-\w+/g)).toHaveLength(1);
    // The rest are wells at rest.
    for (const well of wells.filter((each) => each !== target)) {
      expect(well.className).not.toContain('outline-work-focus');
      expect(well.className).toContain('bg-board-well');
    }
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(target.className).not.toContain('outline-work-focus');
  });
});

describe('the cards as the person chose them', () => {
  test('a field the view hides (its Fields, shared with the List) is not drawn on a card, and the rest still are', async () => {
    try {
      const { view } = await draw(
        {},
        {},
        {},
        [{ key: 'created', dir: 'asc' }],
        new Set(['assignee', 'comments', 'priority', 'createdBy']),
      );
      const task = card(view, 'IZM-14');
      expect(within(task).queryByRole('img', { name: 'Alice' })).toBeNull();
      expect(within(task).queryByTitle('4 comments')).toBeNull();
      expect(task.textContent).not.toContain('High');
      // What is left still says the rest.
      expect(within(task).getByTitle('1 of 2 sub-items done')).toBeDefined();
      expect(task.textContent).toContain('Nov 18');
    } finally {
      localStorage.clear();
    }
  });

  test('the colour along a card’s edge follows its priority or its status, and is not drawn by default', async () => {
    const plain = await draw();
    expect(card(plain.view, 'IZM-14').querySelector('[data-card-accent]')).toBeNull();
    plain.view.unmount();
    localStorage.setItem(cardOptionsKey(IDS.me), writeCardOptions({ accent: 'priority' }));
    try {
      const { view } = await draw();
      expect(
        card(view, 'IZM-19').querySelector('[data-card-accent]')?.getAttribute('data-card-accent'),
      ).toBe('red');
      expect(
        card(view, 'IZM-14').querySelector('[data-card-accent]')?.getAttribute('data-card-accent'),
      ).toBe('amber');
      // A priority of none has no colour to show.
      expect(card(view, 'IZM-16').querySelector('[data-card-accent]')).toBeNull();
      // The carried card wears the colour of the card picked up.
      fireEvent.pointerDown(card(view, 'IZM-19'), {
        button: 0,
        pointerType: 'mouse',
        clientX: 40,
        clientY: 20,
      });
      act(() => {
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 120, clientY: 80 }));
      });
      expect(
        view.container
          .querySelector('[data-lifted-card] [data-card-accent]')
          ?.getAttribute('data-card-accent'),
      ).toBe('red');
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      view.unmount();
      // Status, kept from before: the Board's columns are statuses already, so it falls back to no colour (owner, 2026-12-09).
      localStorage.setItem(cardOptionsKey(IDS.me), writeCardOptions({ accent: 'status' }));
      const again = await draw();
      expect(again.view.container.querySelector('[data-card-accent]')).toBeNull();
    } finally {
      localStorage.clear();
    }
  });
});

describe('a collapsed column (addendum Q5)', () => {
  const strip = (view: Awaited<ReturnType<typeof renderApp>>, name: RegExp): HTMLElement =>
    view.getByRole('button', { name });

  test('Collapse column folds it to a strip of its name and count, kept for this person and project; the strip opens it again', async () => {
    localStorage.clear();
    const { view } = await draw();
    const done = columns(view)[2];
    if (done === undefined) throw new Error('no column');
    await person().click(within(done).getByRole('button', { name: 'More for Done' }));
    expect((await view.findAllByRole('menuitem')).map((each) => each.textContent)).toEqual([
      'Add item here',
      'Rename column',
      'Colour',
      'WIP limit…',
      'Collapse column',
    ]);
    await person().click(view.getByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    const folded = strip(view, /^Done, 1 item\. Expand column$/);
    // Its glyph, its count, then its name on its side.
    expect(folded.textContent).toBe('1Done');
    // Its cards are not drawn; the focus is on the strip that stands for it.
    expect(view.queryByRole('listitem', { name: /^IZM-15 / })).toBeNull();
    expect(document.activeElement === folded).toBe(true);
    view.unmount();
    // Kept on this device for this person and this project.
    const again = await draw();
    expect(strip(again.view, /^Done, 1 item\. Expand column$/)).toBeDefined();
    await person().click(strip(again.view, /^Done, 1 item\. Expand column$/));
    await settle();
    expect(card(again.view, 'IZM-15')).toBeDefined();
    // The focus is on what folds it again: its head's menu (D-418).
    expect(
      document.activeElement === again.view.getByRole('button', { name: 'More for Done' }),
    ).toBe(true);
    again.view.unmount();
    const another = await draw({ project: { ...PROJECT, id: id(701) } });
    expect(another.view.queryByRole('button', { name: /Expand column/ })).toBeNull();
    another.view.unmount();
    localStorage.clear();
  });

  test('the arrows walk past a collapsed column, and a card moved into one leaves the focus on its strip', async () => {
    localStorage.clear();
    const { view, changes } = await draw();
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    await person().keyboard('{ArrowRight}');
    expect(document.activeElement === card(view, 'IZM-15')).toBe(true);
    await person().keyboard('{ArrowLeft}');
    expect(document.activeElement === card(view, 'IZM-14')).toBe(true);
    await person().keyboard('2');
    expect(changes).toEqual([{ status: DOING }]);
    await settle();
    expect(document.activeElement === strip(view, /^In progress, 1 item\. Expand column$/)).toBe(
      true,
    );
    view.unmount();
    localStorage.clear();
  });

  test('a focused card whose column is collapsed leaves the tab stop on a card still shown', async () => {
    localStorage.clear();
    const { view } = await draw();
    act(() => {
      card(view, 'IZM-15').focus();
    });
    const done = columns(view)[2];
    if (done === undefined) throw new Error('no column');
    await person().click(within(done).getByRole('button', { name: 'More for Done' }));
    await person().click(await view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    expect(card(view, 'IZM-14').tabIndex).toBe(0);
    view.unmount();
    localStorage.clear();
  });
});

describe('the board, its order and its hand-offs to the screen', () => {
  test('cards go by due day, an undated one last, and ties by the order they were made; a task outside any stage is not said to be in one', async () => {
    const items = [
      anItem(50, { title: 'Erken', dueOn: '2026-12-01' }),
      anItem(41, { title: 'Aynı gün ikinci', dueOn: '2026-12-05' }),
      anItem(40, { title: 'Aynı gün birinci', dueOn: '2026-12-05' }),
      anItem(31, { title: 'Tarihsiz ikinci' }),
      anItem(30, { title: 'Tarihsiz birinci' }),
    ];
    const { view } = await draw({ items, allItems: items }, {}, {}, [{ key: 'due', dir: 'asc' }]);
    const [first] = columns(view);
    if (first === undefined) throw new Error('no column');
    expect(
      within(first)
        .getAllByRole('listitem')
        // Its name begins with its key and title; what follows (status, due day) is another test's.
        .map((each) => each.getAttribute('aria-label')?.split(',')[0]),
    ).toEqual([
      'IZM-50 Erken',
      'IZM-40 Aynı gün birinci',
      'IZM-41 Aynı gün ikinci',
      'IZM-30 Tarihsiz birinci',
      'IZM-31 Tarihsiz ikinci',
    ]);
    view.unmount();
  });

  test('the menu key on a card opens its menu', async () => {
    const { view } = await draw();
    act(() => {
      card(view, 'IZM-14').focus();
    });
    await person().keyboard('{Shift>}{F10}{/Shift}');
    expect(await view.findByRole('menuitemradio', { name: /^In progress/ })).toBeDefined();
    await person().keyboard('{Escape}');
    view.unmount();
  });

  test('the screen can bring a card into view, step to the next or the previous card across the columns, and focus one even in a folded column', async () => {
    localStorage.clear();
    const showItem: NonNullable<WorkActions['showItem']> = { current: null };
    const stepItem: NonNullable<WorkActions['stepItem']> = { current: null };
    const focusItem: WorkActions['focusItem'] = { current: null };
    const { view } = await draw({}, {}, { showItem, stepItem, focusItem });
    const shown: string[] = [];
    const target = card(view, 'IZM-19');
    target.scrollIntoView = (): void => {
      shown.push('IZM-19');
    };
    showItem.current?.(id(19), id(1));
    showItem.current?.(id(999), null);
    expect(shown).toEqual(['IZM-19']);
    // To do holds IZM-14 then IZM-19, In progress IZM-16, Done IZM-15: J and K walk them in that order and stop at the ends.
    expect(stepItem.current?.(id(14), 1)).toBe(id(19));
    expect(stepItem.current?.(id(19), 1)).toBe(id(16));
    expect(stepItem.current?.(id(16), 1)).toBe(id(15));
    expect(stepItem.current?.(id(15), 1)).toBeNull();
    expect(stepItem.current?.(id(19), -1)).toBe(id(14));
    expect(stepItem.current?.(id(14), -1)).toBeNull();
    expect(stepItem.current?.(id(999), 1)).toBeNull();
    act(() => {
      focusItem.current?.(id(16));
    });
    expect(document.activeElement === card(view, 'IZM-16')).toBe(true);
    const done = columns(view)[2];
    if (done === undefined) throw new Error('no column');
    await person().click(within(done).getByRole('button', { name: 'More for Done' }));
    await person().click(await view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    act(() => {
      focusItem.current?.(id(15));
    });
    expect(
      document.activeElement ===
        view.getByRole('button', { name: /^Done, 1 item\. Expand column$/ }),
    ).toBe(true);
    view.unmount();
    localStorage.clear();
  });

  test('the screen asking the focus for an item with no card (a stage) leaves the tab stop on a card (#1948)', async () => {
    const focusItem: WorkActions['focusItem'] = { current: null };
    const { view } = await draw({}, {}, { focusItem });
    // A panel closed on a task gives the focus to its row, else to its stage: on the Board the stage has no card to take it.
    act(() => {
      focusItem.current?.(id(1));
    });
    expect(card(view, 'IZM-14').tabIndex).toBe(0);
    view.unmount();
  });

  test('with less motion a card asked back is back at once: the screen is told, with no slide to wait for', async () => {
    const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string): MediaQueryList =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          addEventListener: (): void => undefined,
          removeEventListener: (): void => undefined,
        }) as unknown as MediaQueryList,
    });
    try {
      const { view, movedBack } = await draw({ movingBack: new Set([id(19)]) });
      expect(movedBack).toEqual([id(19)]);
      view.unmount();
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', real);
    }
  });

  test('a refusal line on a card has a close of its own, and closing it tells the screen', async () => {
    const { view, dismissed } = await draw({
      notes: new Map([
        [
          id(19),
          {
            words: 'IZM-19 can’t be done yet: something it waits on is still open.',
            refused: true,
            blocked: {
              blockers: [
                {
                  id: id(14),
                  key: 'IZM-14',
                  title: 'Tadilat firması seçimi',
                  projectId: null,
                  archived: false,
                },
              ],
              count: 1,
              mayOverride: false,
              shown: { statusId: DONE },
              request: { status: DONE },
            },
          },
        ],
      ]),
    });
    await person().click(within(card(view, 'IZM-19')).getByRole('button', { name: 'Close' }));
    expect(dismissed).toEqual([id(19)]);
    view.unmount();
  });
});

describe('deleting a card', () => {
  const deleteFrom = async (
    view: Awaited<ReturnType<typeof renderApp>>,
    key: string,
  ): Promise<void> => {
    await person().click(within(card(view, key)).getByRole('button', { name: `More for ${key}` }));
    await person().click(await view.findByRole('menuitem', { name: 'Delete' }));
  };

  test('the menu’s Delete asks first, says what goes with a card that holds others, and leaves everything if it is given up', async () => {
    const deleted: string[] = [];
    const { view } = await draw(
      {},
      {
        deleteWorkItem: (_workspace, itemId) => {
          deleted.push(itemId);
          return Promise.resolve();
        },
      },
    );
    await deleteFrom(view, 'IZM-14');
    const dialog = await view.findByRole('dialog', { name: 'Delete this item?' });
    expect(dialog.textContent).toContain(
      '“Tadilat firması seçimi” and the 2 items under it are deleted for everybody and cannot be brought back.',
    );
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(view.queryByRole('dialog', { name: 'Delete this item?' })).toBeNull();
    });
    expect(deleted).toEqual([]);
    view.unmount();
  });

  test('a card with nothing under it is deleted on the confirm, by its own id', async () => {
    const deleted: string[] = [];
    const { view } = await draw(
      {},
      {
        deleteWorkItem: (_workspace, itemId) => {
          deleted.push(itemId);
          return Promise.resolve();
        },
      },
    );
    await deleteFrom(view, 'IZM-19');
    const dialog = await view.findByRole('dialog', { name: 'Delete this item?' });
    expect(dialog.textContent).toContain(
      '“Elektrik projesi” is deleted for everybody in the workspace and cannot be brought back.',
    );
    await person().click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(deleted).toEqual([id(19)]);
    });
    view.unmount();
  });

  test('a delete the server refuses is said in a toast, and the card stays', async () => {
    const { view } = await draw(
      {},
      { deleteWorkItem: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')) },
    );
    await deleteFrom(view, 'IZM-19');
    const dialog = await view.findByRole('dialog', { name: 'Delete this item?' });
    await person().click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await view.findByText(/^The item was not deleted\./)).toBeDefined();
    expect(card(view, 'IZM-19')).toBeDefined();
    view.unmount();
  });
});

describe('coloured columns (D-392)', () => {
  const head = (column: HTMLElement): HTMLElement => {
    const found = column.querySelector<HTMLElement>('header');
    if (found === null) throw new Error('no head');
    return found;
  };
  const body = (column: HTMLElement): HTMLElement => {
    const found = column.querySelector<HTMLElement>('[data-board-body]');
    if (found === null) throw new Error('no body');
    return found;
  };
  const classes = (element: Element): string[] => element.className.split(' ');

  test('a column is a neutral well (D-418): its head the status’s pill in its hue, the count inside it as the List’s, no tint at rest', async () => {
    const { view } = await draw();
    const [todo, doing, done] = columns(view);
    if (todo === undefined || doing === undefined || done === undefined)
      throw new Error('no column');
    for (const column of [todo, doing, done]) {
      // The well: its own ground inside the List rows' quieter hairline (D-463), the same for every status, so the hue tints
      // nothing at rest and the cards' firmer line leads.
      expect(classes(column)).toContain('bg-board-well');
      expect(classes(column)).toContain('inset-ring-table-divider');
      expect(classes(column).filter((name) => name.startsWith('bg-'))).toEqual(['bg-board-well']);
      expect(classes(body(column)).some((name) => name.startsWith('bg-'))).toBe(false);
      // No band and no hue line on the head: the pill carries the status.
      expect(classes(head(column)).some((name) => name.startsWith('bg-pill-'))).toBe(false);
      expect(classes(head(column)).some((name) => name.startsWith('after:'))).toBe(false);
    }
    // The pill: the status's tint, words and edge, its glyph beside its name, as the List's group heads.
    const pill = (column: HTMLElement): string[] => {
      const found = column.querySelector('[data-column-pill]');
      if (found === null) throw new Error('no pill');
      return classes(found);
    };
    for (const name of ['bg-pill-blue-bg', 'text-pill-blue-ink', 'inset-ring-pill-blue-edge'])
      expect(pill(doing)).toContain(name);
    expect(pill(done)).toContain('bg-pill-green-bg');
    expect(pill(todo)).toContain('bg-pill-neutral-bg');
    expect(head(doing).querySelector('[data-column-pill] svg')).not.toBeNull();
    expect(
      within(head(doing)).getByText('In progress').closest('[data-column-pill]'),
    ).not.toBeNull();
    // The count is the pill's own words, as the List's group pill holds its count: no badge of its own beside the name.
    const count = within(head(doing)).getByText('1');
    expect(count.closest('[data-column-pill]')).not.toBeNull();
    expect(classes(count).some((name) => name.startsWith('bg-'))).toBe(false);
    expect(classes(count)).toContain('tabular-nums');
    expect(within(head(todo)).getByText('2').closest('[data-column-pill]')).not.toBeNull();
    view.unmount();
  });

  test('an empty column says so, and how to fill it to whoever may add', async () => {
    const items = ITEMS.filter((item) => item.statusId !== DONE);
    const { view } = await draw({ items, allItems: items });
    const done = columns(view)[2];
    if (done === undefined) throw new Error('no column');
    expect(within(done).getByText('Nothing in Done')).toBeDefined();
    expect(within(done).getByText('Drop an item here or add one')).toBeDefined();
    view.unmount();
    const reader = await draw({
      items,
      allItems: items,
      rights: { edit: false, containers: false },
    });
    const read = columns(reader.view)[2];
    if (read === undefined) throw new Error('no column');
    expect(within(read).getByText('Nothing in Done')).toBeDefined();
    expect(within(read).queryByText('Drop an item here or add one')).toBeNull();
    reader.view.unmount();
  });

  test('its head holds Add and the menu, no Collapse of its own: the menu folds it, so the name has the room (D-418)', async () => {
    localStorage.clear();
    const { view } = await draw();
    const done = columns(view)[2];
    if (done === undefined) throw new Error('no column');
    const head = done.querySelector('header');
    if (head === null) throw new Error('no head');
    expect(within(head).queryByRole('button', { name: /Collapse/ })).toBeNull();
    expect(within(head).getByRole('button', { name: 'Add an item to Done' })).toBeDefined();
    await person().click(within(head).getByRole('button', { name: 'More for Done' }));
    await person().click(await view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    expect(view.getByRole('button', { name: /^Done, 1 item\. Expand column$/ })).toBeDefined();
    view.unmount();
    localStorage.clear();
  });

  test('Colour in its menu offers the eight tones, the status’s own checked, and sends the statuses whole with the new tone on that one alone', async () => {
    const sent: unknown[] = [];
    const { view } = await draw(
      {},
      {
        // Someone added a status since the board was drawn: the list sent is the project as the server has it now.
        project: () => Promise.resolve({ ...PROJECT, statuses: [...PROJECT.statuses, REVIEW] }),
        putProjectStatuses: (_workspace, _project, input) => {
          sent.push(input);
          return Promise.resolve(PROJECT);
        },
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Colour' }));
    const tones = await view.findAllByRole('menuitemradio');
    expect(tones.map((tone) => tone.textContent)).toEqual([
      'Grey',
      'Blue',
      'Violet',
      'Teal',
      'Green',
      'Amber',
      'Red',
      'Pink',
    ]);
    expect(tones[1]?.getAttribute('aria-checked')).toBe('true');
    await person().click(view.getByRole('menuitemradio', { name: 'Violet' }));
    await settle();
    expect(sent).toEqual([
      {
        statuses: [
          { id: TODO, name: 'To do', category: 'open' },
          { id: DOING, name: 'In progress', category: 'open', tone: 'violet' },
          { id: DONE, name: 'Done', category: 'done' },
          { id: REVIEW.id, name: 'Review', category: 'open' },
        ],
      },
    ]);
    view.unmount();
  });

  test('Rename column edits the name in its head: Enter sends the statuses whole with the new name, Escape keeps the old one', async () => {
    const sent: unknown[] = [];
    const { view } = await draw(
      {},
      {
        project: () => Promise.resolve(PROJECT),
        putProjectStatuses: (_workspace, _project, input) => {
          sent.push(input);
          return Promise.resolve(PROJECT);
        },
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Rename column' }));
    const field = await within(doing).findByRole('textbox', { name: 'Column name' });
    await waitFor(() => {
      expect(document.activeElement === field).toBe(true);
    });
    await person().keyboard('{Escape}');
    await settle();
    expect(within(doing).queryByRole('textbox', { name: 'Column name' })).toBeNull();
    // The focus is back on the menu it was opened from.
    expect(
      document.activeElement ===
        within(doing).getByRole('button', { name: 'More for In progress' }),
    ).toBe(true);
    // A name emptied keeps the old one, and nothing is sent.
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Rename column' }));
    await person().clear(await within(doing).findByRole('textbox', { name: 'Column name' }));
    await person().keyboard('{Enter}');
    await settle();
    expect(sent).toEqual([]);
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Rename column' }));
    const again = await within(doing).findByRole('textbox', { name: 'Column name' });
    await person().clear(again);
    await person().type(again, 'Sürüyor{Enter}');
    await settle();
    expect(sent).toEqual([
      {
        statuses: [
          { id: TODO, name: 'To do', category: 'open' },
          { id: DOING, name: 'Sürüyor', category: 'open' },
          { id: DONE, name: 'Done', category: 'done' },
        ],
      },
    ]);
    view.unmount();
  });

  test('a column whose status someone removed meanwhile sends nothing, and says it is gone', async () => {
    const sent: unknown[] = [];
    const { view } = await draw(
      {},
      {
        project: () =>
          Promise.resolve({
            ...PROJECT,
            statuses: PROJECT.statuses.filter((status) => status.id !== DOING),
          }),
        putProjectStatuses: (_workspace, _project, input) => {
          sent.push(input);
          return Promise.resolve(PROJECT);
        },
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Colour' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Red' }));
    expect(
      await view.findByText('The column wasn’t changed. Someone removed it meanwhile.'),
    ).toBeDefined();
    expect(sent).toEqual([]);
    view.unmount();
  });

  test('a change of a column the server refuses is said in a toast', async () => {
    const { view } = await draw(
      {},
      {
        project: () => Promise.resolve(PROJECT),
        putProjectStatuses: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')),
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'Colour' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Red' }));
    expect(
      await view.findByText(/^The column wasn’t changed\. Something went wrong/),
    ).toBeDefined();
    view.unmount();
  });
});

describe('a card’s densities, quick actions and changes in place (D-394)', () => {
  test('the view’s density is the cards’: comfortable when it says none', async () => {
    const plain = await draw();
    expect(card(plain.view, 'IZM-19').dataset['density']).toBe('comfortable');
    plain.view.unmount();
    const compact = await draw({}, {}, {}, [{ key: 'created', dir: 'asc' }], undefined, 'compact');
    expect(card(compact.view, 'IZM-19').dataset['density']).toBe('compact');
  });

  test('its quick actions: Assign to me, Change due date and Open for whoever may change it; a reader has Open alone', async () => {
    const { view, changes, opened } = await draw();
    const bar = within(await hovered(view, 'IZM-19')).getByRole('toolbar', {
      name: 'Quick actions for IZM-19',
    });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Assign to me', 'Change due date', 'Open', 'More for IZM-19']);
    await person().click(within(bar).getByRole('button', { name: 'Open' }));
    expect(opened).toEqual([id(19)]);
    await person().click(within(bar).getByRole('button', { name: 'Assign to me' }));
    expect(changes).toEqual([{ assigneeId: IDS.me }]);
    view.unmount();
    const reader = await draw({ rights: { edit: false, containers: false } });
    const readerBar = within(await hovered(reader.view, 'IZM-19')).getByRole('toolbar');
    expect(
      within(readerBar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Open', 'More for IZM-19']);
    // Its due day and its face are words, not buttons.
    expect(
      within(await hovered(reader.view, 'IZM-19')).queryByRole('button', { name: /^Due date/ }),
    ).toBeNull();
    expect(
      within(await hovered(reader.view, 'IZM-14')).queryByRole('button', { name: /^Assignee/ }),
    ).toBeNull();
  });

  test('only the card the person is at draws its quick buttons and pickers; the rest keep their menu alone', async () => {
    const { view } = await draw();
    const resting = card(view, 'IZM-16');
    expect(
      within(within(resting).getByRole('toolbar'))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['More for IZM-16']);
    expect(within(resting).queryByRole('button', { name: /^Due date/ })).toBeNull();
    await person().hover(resting);
    expect(within(card(view, 'IZM-16')).getByRole('button', { name: /^Due date/ })).toBeDefined();
  });

  test('F2 changes its title in place: Enter sends it, and once taken a toast says so with Undo', async () => {
    const { view, changes, ends } = await draw();
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('{F2}');
    const field = view.getByRole('textbox', { name: 'Title of IZM-19' });
    expect(document.activeElement === field).toBe(true);
    await person().keyboard('{Control>}a{/Control}Şalt panosu ve aydınlatma{Enter}');
    expect(changes).toEqual([{ title: 'Şalt panosu ve aydınlatma' }]);
    expect(view.queryByRole('textbox', { name: 'Title of IZM-19' })).toBeNull();
    act(() => {
      ends[0]?.('accepted');
    });
    await settle();
    expect(view.getByText('IZM-19 renamed')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    expect(changes).toEqual([
      { title: 'Şalt panosu ve aydınlatma' },
      { title: 'Elektrik projesi' },
    ]);
  });

  test('a rename is sent against the card as the field opened, though somebody’s write landed while it was typed (#1980)', async () => {
    const seen: (SnapshotItem | undefined)[] = [];
    const { view, elsewhere } = await draw(
      {},
      {},
      {
        change: (_item, _shown, _request, _then, _unsent, was) => {
          seen.push(was);
        },
      },
    );
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('{F2}');
    const opened = ITEMS.find((each) => each.number === 19);
    elsewhere((work) => {
      const items = work.items.map((each) =>
        each.number === 19
          ? { ...each, title: 'Onun başlığı', updatedAt: '2026-12-01T08:00:00.000Z' }
          : each,
      );
      return { ...work, items, allItems: items };
    });
    await person().keyboard('{Control>}a{/Control}Benim başlığım{Enter}');
    expect(seen).toEqual([opened]);
  });

  test('a double click on its title changes it in place too; Escape leaves it as it was', async () => {
    const { view, changes } = await draw();
    await person().dblClick(within(card(view, 'IZM-19')).getByText('Elektrik projesi'));
    expect(view.getByRole('textbox', { name: 'Title of IZM-19' })).toBeDefined();
    await person().keyboard('Başka{Escape}');
    expect(view.queryByRole('textbox', { name: 'Title of IZM-19' })).toBeNull();
    expect(changes).toEqual([]);
  });

  test('a title left for somewhere else is kept, and the focus stays where it went', async () => {
    const { view, changes } = await draw();
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('{F2}');
    await person().keyboard('{Control>}a{/Control}Aydınlatma');
    const elsewhere = view.getByRole('button', { name: 'Add an item to To do' });
    act(() => {
      elsewhere.focus();
    });
    await settle();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(changes).toEqual([{ title: 'Aydınlatma' }]);
    expect(document.activeElement === elsewhere).toBe(true);
  });

  test('a reader cannot change a title in place', async () => {
    const { view } = await draw({ rights: { edit: false, containers: false } });
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('{F2}');
    expect(view.queryByRole('textbox', { name: 'Title of IZM-19' })).toBeNull();
    await person().dblClick(within(card(view, 'IZM-19')).getByText('Elektrik projesi'));
    expect(view.queryByRole('textbox', { name: 'Title of IZM-19' })).toBeNull();
  });

  test('its due day opens the day picker: a day chosen is sent, and once taken said with Undo', async () => {
    const { view, changes, ends } = await draw();
    await person().click(
      within(await hovered(view, 'IZM-19')).getByRole('button', { name: 'Due date: Dec 2' }),
    );
    const picker = await view.findByRole('dialog');
    await person().click(within(picker).getByRole('button', { name: /^Tomorrow/ }));
    expect(changes).toEqual([{ dueOn: '2026-12-01' }]);
    act(() => {
      ends[0]?.('accepted');
    });
    await settle();
    expect(view.getByText('IZM-19 is due Dec 1')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    expect(changes).toEqual([{ dueOn: '2026-12-01' }, { dueOn: '2026-12-02' }]);
  });

  test('No date in the picker clears its due day, said so with Undo', async () => {
    const { view, changes, ends } = await draw();
    await person().click(
      within(await hovered(view, 'IZM-19')).getByRole('button', { name: 'Due date: Dec 2' }),
    );
    const picker = await view.findByRole('dialog');
    await person().click(within(picker).getByRole('button', { name: /^No date/ }));
    expect(changes).toEqual([{ dueOn: null }]);
    act(() => {
      ends[0]?.('accepted');
    });
    await settle();
    expect(view.getByText('IZM-19 has no due date')).toBeDefined();
  });

  test('a person chosen from an empty face is given it, by name', async () => {
    const { view, changes, ends } = await draw();
    await person().click(
      within(await hovered(view, 'IZM-19')).getByRole('button', { name: 'Assignee: Nobody' }),
    );
    await person().click(await view.findByRole('option', { name: /Alice/ }));
    expect(changes).toEqual([{ assigneeId: IDS.alice }]);
    act(() => {
      ends[0]?.('accepted');
    });
    await settle();
    expect(view.getByText(/IZM-19.*Alice/)).toBeDefined();
  });

  test('a press in the title’s field is the field’s: it neither opens the card nor starts a drag', async () => {
    const { view, opened } = await draw();
    act(() => {
      card(view, 'IZM-19').focus();
    });
    await person().keyboard('{F2}');
    await person().click(view.getByRole('textbox', { name: 'Title of IZM-19' }));
    expect(opened).toEqual([]);
    // A double click on a control inside the card is the control's, not a rename.
    await person().keyboard('{Escape}');
    await person().dblClick(
      within(await hovered(view, 'IZM-19')).getByRole('button', { name: 'Due date: Dec 2' }),
    );
    await person().keyboard('{Escape}');
    expect(view.queryByRole('textbox', { name: 'Title of IZM-19' })).toBeNull();
  });

  test('a click on its due day or its face opens that picker alone, not the card', async () => {
    const { view, opened } = await draw();
    await person().click(
      within(await hovered(view, 'IZM-19')).getByRole('button', { name: 'Due date: Dec 2' }),
    );
    await view.findByRole('dialog');
    await person().keyboard('{Escape}');
    await person().click(
      within(await hovered(view, 'IZM-14')).getByRole('button', { name: 'Assignee: Alice' }),
    );
    await view.findByRole('listbox');
    await person().keyboard('{Escape}');
    expect(opened).toEqual([]);
  });

  test('its face opens the person picker: who is chosen is sent', async () => {
    const { view, changes } = await draw();
    await person().click(
      within(await hovered(view, 'IZM-14')).getByRole('button', { name: 'Assignee: Alice' }),
    );
    await person().click(await view.findByRole('option', { name: /Nobody/ }));
    expect(changes).toEqual([{ assigneeId: null }]);
  });

  test('quick add at a column’s top from its head, at its foot from Add item: Enter keeps it open, Escape lets it go', async () => {
    const made: { title: string; statusId: string | undefined }[] = [];
    const { view } = await draw(
      {},
      {
        createWorkItem: (_workspace, input) => {
          made.push({ title: input.title, statusId: input.statusId });
          return Promise.resolve({ title: input.title } as Awaited<
            ReturnType<Api['createWorkItem']>
          >);
        },
      },
    );
    const [first] = columns(view);
    if (first === undefined) throw new Error('no column');
    await person().click(view.getByRole('button', { name: 'Add an item to To do' }));
    const top = within(first).getByRole('textbox', { name: 'New item title' });
    // At the top: before the column's first card.
    const firstCard = within(first).getAllByRole('listitem')[0];
    expect(
      firstCard !== undefined &&
        (top.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
    await person().keyboard('Çatı onarımı{Enter}');
    await settle();
    expect(made).toEqual([{ title: 'Çatı onarımı', statusId: TODO }]);
    expect(within(first).getByRole('textbox', { name: 'New item title' })).toBeDefined();
    await person().keyboard('{Escape}');
    expect(within(first).queryByRole('textbox', { name: 'New item title' })).toBeNull();
    await person().click(within(first).getByRole('button', { name: 'Add item' }));
    const bottom = within(first).getByRole('textbox', { name: 'New item title' });
    const lastCard = within(first).getAllByRole('listitem').at(-1);
    expect(
      lastCard !== undefined &&
        (bottom.compareDocumentPosition(lastCard) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
    ).toBe(true);
  });
});

describe('a column’s work-in-progress limit (D-396)', () => {
  /** The project with one status given a limit. */
  const limited = (
    statusId: string,
    wipLimit: number,
    wipMode: 'soft' | 'hard',
  ): ProjectDetail => ({
    ...PROJECT,
    statuses: PROJECT.statuses.map((status) =>
      status.id === statusId ? { ...status, wipLimit, wipMode } : status,
    ),
  });
  const headOf = (view: Awaited<ReturnType<typeof renderApp>>, at: number): HTMLElement => {
    const found = columns(view)[at]?.querySelector('header');
    if (found === null || found === undefined) throw new Error('no head');
    return found;
  };

  test('a column with no limit shows its count alone and no meter', async () => {
    const { view } = await draw();
    expect(within(headOf(view, 0)).queryByRole('meter')).toBeNull();
    expect(within(headOf(view, 0)).getByText('2')).toBeDefined();
    view.unmount();
  });

  test('its meter says its cards against its limit in words, as a screen reader hears it; a stage is not counted', async () => {
    // To do holds two cards and a stage.
    const { view } = await draw({ project: limited(TODO, 4, 'soft') });
    const head = headOf(view, 0);
    const meter = within(head).getByRole('meter');
    expect(meter.getAttribute('aria-valuenow')).toBe('2');
    expect(meter.getAttribute('aria-valuemax')).toBe('4');
    expect(meter.getAttribute('aria-label')).toBe('2 of 4 in progress, a limit that warns');
    expect(within(head).getByText('2/4')).toBeDefined();
    expect(within(head).getByText('2 of 4')).toBeDefined();
    view.unmount();
  });

  test('the last place, the limit and past it are said in words, amber where it warns and red where it refuses', async () => {
    const last = await draw({ project: limited(TODO, 3, 'hard') });
    expect(within(headOf(last.view, 0)).getByText('1 place left')).toBeDefined();
    last.view.unmount();

    const atHard = await draw({ project: limited(TODO, 2, 'hard') });
    const full = within(headOf(atHard.view, 0)).getByText('At limit');
    expect(full.className).toContain('text-pill-red-ink');
    expect(within(headOf(atHard.view, 0)).getByText('2/2').className).toContain('bg-solid-red-bg');
    atHard.view.unmount();

    const atSoft = await draw({ project: limited(TODO, 2, 'soft') });
    expect(within(headOf(atSoft.view, 0)).getByText('At limit').className).not.toContain(
      'text-pill-red-ink',
    );
    atSoft.view.unmount();

    const over = await draw({ project: limited(TODO, 1, 'soft') });
    const past = within(headOf(over.view, 0)).getByText('1 over limit');
    expect(past.className).toContain('text-pill-amber-ink');
    const passed = within(headOf(over.view, 0)).getByText('2/1');
    expect(passed.className).toContain('bg-solid-amber-bg');
    // Inside the pill, as the List's count, its badge kept so the warning still stands out (D-418).
    expect(passed.closest('[data-column-pill]')).not.toBeNull();
    expect(passed.getAttribute('title')).toBe('2 cards, limit 1');
    over.view.unmount();
  });

  test('a folded column keeps its count and limit on the strip’s solid badge, its words in its title', async () => {
    localStorage.clear();
    const { view } = await draw({ project: limited(TODO, 3, 'soft') });
    await person().click(within(headOf(view, 0)).getByRole('button', { name: 'More for To do' }));
    await person().click(await view.findByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    const folded = view.getByRole('button', { name: /^To do, 2 items\. Expand column$/ });
    const count = within(folded).getByText('2/3');
    expect(count.getAttribute('title')).toBe('2 cards, limit 3');
    expect(count.className).toContain('bg-solid-neutral-bg');
    view.unmount();
    localStorage.clear();
  });

  test('the meter counts every card of the status, those the view’s filter hides too, as the server does', async () => {
    const shown = ITEMS.filter((item) => item.id !== id(19));
    const { view } = await draw({
      project: limited(TODO, 4, 'hard'),
      items: shown,
      allItems: ITEMS,
    });
    expect(within(headOf(view, 0)).getByRole('meter').getAttribute('aria-valuenow')).toBe('2');
    view.unmount();
  });

  test('WIP limit… in its menu sets a limit and its mode, sending the statuses whole with the limit on that one alone', async () => {
    const sent: unknown[] = [];
    const { view } = await draw(
      {},
      {
        project: () => Promise.resolve(PROJECT),
        putProjectStatuses: (_workspace, _project, input) => {
          sent.push(input);
          return Promise.resolve(PROJECT);
        },
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'WIP limit…' }));
    const dialog = await view.findByRole('dialog', {
      name: 'Work-in-progress limit for In progress',
    });
    const field = within(dialog).getByRole('spinbutton', { name: 'Limit' });
    await person().type(field, '3');
    await person().click(within(dialog).getByRole('radio', { name: /Refuse/ }));
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([
      {
        statuses: [
          { id: TODO, name: 'To do', category: 'open' },
          { id: DOING, name: 'In progress', category: 'open', wipLimit: 3, wipMode: 'hard' },
          { id: DONE, name: 'Done', category: 'done' },
        ],
      },
    ]);
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('a limit outside 1 to 99 is said in the field and not sent; Clear limit sends none', async () => {
    const sent: unknown[] = [];
    const project = limited(DOING, 2, 'soft');
    const { view } = await draw(
      { project },
      {
        project: () => Promise.resolve(project),
        putProjectStatuses: (_workspace, _project, input) => {
          sent.push(input);
          return Promise.resolve(project);
        },
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'WIP limit…' }));
    const dialog = await view.findByRole('dialog');
    const field = within(dialog).getByRole('spinbutton', { name: 'Limit' });
    expect((field as HTMLInputElement).value).toBe('2');
    expect(within(dialog).getByRole('radio', { name: /Warn/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await person().clear(field);
    await person().type(field, '100');
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(within(dialog).getByText('Give a whole number from 1 to 99.')).toBeDefined();
    expect(sent).toEqual([]);
    await person().click(within(dialog).getByRole('button', { name: 'Clear limit' }));
    await settle();
    expect(sent).toEqual([
      {
        statuses: [
          { id: TODO, name: 'To do', category: 'open' },
          { id: DOING, name: 'In progress', category: 'open', wipLimit: null },
          { id: DONE, name: 'Done', category: 'done' },
        ],
      },
    ]);
    view.unmount();
  });

  test('a limit past twelve places is metered as one bar, filled as far as the cards reach', async () => {
    const { view } = await draw({ project: limited(TODO, 20, 'soft') });
    const meter = within(headOf(view, 0)).getByRole('meter');
    expect(meter.children).toHaveLength(1);
    expect(meter.querySelector<HTMLElement>('[style]')?.style.width).toBe('10%');
    view.unmount();
  });

  test('the mode is a radio group the arrows walk, its words saying what the choice does', async () => {
    const { view } = await draw(
      {},
      {
        project: () => Promise.resolve(PROJECT),
        putProjectStatuses: () => Promise.resolve(PROJECT),
      },
    );
    const doing = columns(view)[1];
    if (doing === undefined) throw new Error('no column');
    await person().click(within(doing).getByRole('button', { name: 'More for In progress' }));
    await person().click(await view.findByRole('menuitem', { name: 'WIP limit…' }));
    const dialog = await view.findByRole('dialog');
    const warn = within(dialog).getByRole('radio', { name: /^Warn/ });
    const refuse = within(dialog).getByRole('radio', { name: /^Refuse/ });
    expect(warn.getAttribute('tabindex')).toBe('0');
    expect(refuse.getAttribute('tabindex')).toBe('-1');
    expect(
      within(dialog).getByText('Cards still come in, and the column says it is over.'),
    ).toBeDefined();
    warn.focus();
    fireEvent.keyDown(warn, { key: 'ArrowRight' });
    expect(refuse.getAttribute('aria-checked')).toBe('true');
    expectFocusOn(refuse);
    expect(
      within(dialog).getByText('No one can add or move a card in past the limit.'),
    ).toBeDefined();
    fireEvent.keyDown(refuse, { key: 'ArrowLeft' });
    expect(warn.getAttribute('aria-checked')).toBe('true');
    // Another key is not the group's.
    fireEvent.keyDown(warn, { key: 'a' });
    expect(warn.getAttribute('aria-checked')).toBe('true');
    view.unmount();
  });

  test('whoever may not change the project sees the meter, and no WIP limit… in the menu', async () => {
    const { view } = await draw({
      project: limited(TODO, 4, 'hard'),
      rights: { edit: false, containers: false },
    });
    expect(within(headOf(view, 0)).getByRole('meter')).toBeDefined();
    await person().click(
      within(columns(view)[0] ?? document.body).getByRole('button', { name: 'More for To do' }),
    );
    await view.findByRole('menuitem', { name: 'Collapse column' });
    expect(view.queryByRole('menuitem', { name: 'WIP limit…' })).toBeNull();
    view.unmount();
  });
});
