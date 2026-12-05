/**
 * A project's Board as the approved design draws it (2026-11-30): a column per status, headed by its name and count; a card
 * per item that is not a stage, by due date, with its key, what it is in, its priority when high or urgent, its due day, its
 * sub-items done, its comments and its assignee; moved by its menu or a number key, walked by the arrows, opened by Enter.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { ProjectDetail, SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { WorkToaster } from '../parts/work-toast';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import BoardView from './board-view';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';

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
    { id: TODO, name: 'To do', position: 0, category: 'open', tone: 'neutral', glyph: 'dashed' },
    { id: DOING, name: 'In progress', position: 1, category: 'open', tone: 'blue', glyph: 'half' },
    { id: DONE, name: 'Done', position: 2, category: 'done', tone: 'green', glyph: 'check' },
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
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  changes: UpdateWorkItemRequest[];
  opened: string[];
  /** How each change ends, as the server will say: called by the test. */
  ends: ((end: ChangeEnd) => void)[];
}> => {
  const changes: UpdateWorkItemRequest[] = [];
  const ends: ((end: ChangeEnd) => void)[] = [];
  const opened: string[] = [];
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
    change: (_item, _shown, request, then) => {
      changes.push(request);
      ends.push(then ?? ((): void => undefined));
    },
    movedBack: () => undefined,
    dismissNote: () => undefined,
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    focusItem: { current: null },
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <BoardView
          work={work}
          view={{ grouping: null, sort: 'created', openId: null }}
          actions={actions}
          items={work.items}
          label="Yeni şube açılışı"
        />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi(api) },
  );
  await settle();
  return { view, changes, opened, ends };
};

const columns = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement[] => [
  ...view.container.querySelectorAll<HTMLElement>('section[data-board-column]'),
];

const card = (view: Awaited<ReturnType<typeof renderApp>>, key: string): HTMLElement =>
  view.getByRole('listitem', { name: new RegExp(`^${key} `) });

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
    ).toEqual(['IZM-14 Tadilat firması seçimi', 'IZM-19 Elektrik projesi']);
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
    const { view } = await draw();
    const task = card(view, 'IZM-14');
    expect(task.textContent).toContain('IZM-14');
    // A task is in its stage; a sub-item is in its task, by key.
    expect(task.textContent).toContain('Kira ve tadilat');
    expect(card(view, 'IZM-16').textContent).toContain('in IZM-14 Tadilat firması seçimi');
    expect(task.textContent).toContain('High');
    expect(card(view, 'IZM-19').textContent).toContain('Urgent');
    // Low, medium and none draw no tag on a card.
    expect(card(view, 'IZM-16').querySelector('.flex-wrap')).toBeNull();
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
      'Collapse column',
    ]);
    await person().click(view.getByRole('menuitem', { name: 'Collapse column' }));
    await settle();
    const folded = strip(view, /^Done, 1 item\. Expand column$/);
    expect(folded.textContent).toBe('Done1');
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
