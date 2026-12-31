/**
 * The item panel (approved design, 2026-11-30): a change is sent against the item as the panel showed it, so somebody
 * else's write is never overwritten unseen — their value is shown, "Changed by …" sits on each field they changed, the toast
 * names those fields, and Use mine sends the person's value again; the start and the estimate are changed in place, the
 * estimate typed as "1h 30m"; the add line gives focus back to Add sub-item; a guest sees the item but nothing to change it.
 */
import { groupNameOf } from '../../testing/group-name';
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  WORK_ITEM_BODY_MAX,
  type OverviewRow,
  type ChangedWorkItem,
  type MeResponse,
  type ProjectDetail,
  type ProjectSnapshot,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkspaceMember,
} from '@purlay/types';
import type { Api } from '../../data/api';
import type { ClientStorage } from '../../data/browser-storage';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { PlainRichSurface, reachDescription } from '../../testing/plain-rich-surface';
import { expectFocusOn } from '../../testing/focus';
import { IDS, NO_PROFILE, WHEN, aSession, aSignedInApi, aUser } from '../../testing/fixtures';
import { memoryStorage } from '../../testing/fakes';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider, useWorkspace } from '../shell/workspace';
import ItemPanel from './item-panel';
import { plainAsMarkdown } from '../content/editing/plain-text';
import { WorkToaster } from './parts/work-toast';
import { useOptimisticChanges } from './optimistic-change';
import { projectSnapshotKey } from './project-store';
import { onPhone } from './testing/idea-screen-world';
import { blockedRefusal, blockingLeadRefusal } from './testing/project-world';
import type { ProjectWork, WorkActions } from './views/project-views';
import { viewSlot, type ViewHandle, type ViewSlot } from './views/view-handle';
import { forgetUnsavedDescriptions } from './unsaved-descriptions';

installDom();

/** The rows beside the panel, as the view that draws them answers for them; `over` is what a test has it answer. */
const drawnView = (over: Partial<ViewHandle> = {}): ViewSlot => {
  const slot = viewSlot();
  slot.give({
    focusItem: (itemId) => {
      document.querySelector<HTMLElement>(`[data-row="${itemId}"]`)?.focus();
    },
    stepItem: () => null,
    showItem: null,
    revealItem: null,
    foldGroups: null,
    ...over,
  });
  return slot;
};
const ROWS = drawnView();

/*
 * The description's formatted surface needs a browser's contenteditable input to be typed into (as Chat's composer suite
 * says): these tests type the description's text into a plain field that keeps the editor's contract; the formatted surface
 * has its own tests (`description-editor.test.tsx`).
 */
const realEditor = await import('../content/editing/rich-editor');
await mock.module('../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../content/editing/rich-editor', () => realEditor);
});

// A description still unsaved as a test ends is kept for the page's life, which here is the whole file's.
afterEach(forgetUnsavedDescriptions);

/** The Projects toasts live in one store for the whole run: each said here is taken away, so the next file starts with none. */
const clearToasts = async (): Promise<void> => {
  for (const toast of document.querySelectorAll('[aria-live="polite"] > div'))
    fireEvent.keyDown(toast, { key: 'Escape' });
  await settle();
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const id = (n: number): string => `0199155c-${(0x9000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
const TASK_TYPE = id(901);
const STAGE_TYPE = id(900);
const TODO = id(800);
const DONE = id(802);
const SEEN_AT = '2026-11-30T09:00:00.000Z';
const THEIRS_AT = '2026-11-30T09:30:00.000Z';
const AYSE = { ...aUser('ayse', IDS.alice), displayName: 'Ayşe Yılmaz' };
/** A member a guest's members list leaves out: the project's answer tells her name. */
const ZEYNEP = { ...aUser('zeynep', IDS.bob), displayName: 'Zeynep Kaya' };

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
    { id: TASK_TYPE, name: 'Task', position: 0, glyph: 'task', contains: false },
    { id: STAGE_TYPE, name: 'Stage', position: 1, glyph: 'stage', contains: true },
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
      id: DONE,
      name: 'Done',
      position: 1,
      category: 'done',
      tone: 'green',
      glyph: 'check',
      wipLimit: null,
      wipMode: 'soft',
    },
  ],
  itemCounts: { total: 1, open: 1, done: 0, finishedAt: null },
  people: [ZEYNEP],
};

const ROW: SnapshotItem = {
  id: id(14),
  number: 14,
  rank: 'V',
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: TASK_TYPE,
  title: 'Tadilat firması seçimi',
  state: 'open',
  statusId: TODO,
  assigneeId: ZEYNEP.id,
  startsOn: null,
  dueOn: '2026-12-10',
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: SEEN_AT,
  updatedBy: null,
  createdBy: null,
};

const recordOf = (row: SnapshotItem, over: Partial<WorkItem> = {}): WorkItem => ({
  ...row,
  body: '',
  bodyFormat: 'plain',
  createdBy: IDS.me,
  createdAt: '2026-11-30T08:00:00.000Z',
  projectId: PROJECT.id,
  ...over,
});

const MEMBERS: readonly WorkspaceMember[] = [
  { user: AYSE, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
];

/** The panel over a snapshot held where the project's screen holds it, so a change shows on its row as it does there. */
const Harness = ({
  onClose,
  guest,
  items,
  openId,
  onScreen,
  onOpen,
  draft,
  held,
  does,
}: {
  /** The open work around the item: what it waits on, and what waits on it. */
  readonly held: Partial<Pick<ProjectWork, 'blockedBy' | 'blocks'>>;
  /** What the screen does for the panel, where a test looks at it. */
  readonly does: Partial<WorkActions>;
  readonly onClose: () => void;
  readonly onOpen: (itemId: string) => void;
  readonly guest: boolean;
  /**
   * An add line open in the view: a field being typed in outside the panel, or the List's draft row, whose form is marked
   * `data-draft-row` while it is open (`row-typed`: its field focused as it appears, as the panel arrives); or a List cell's
   * title field, focused as it appears, as the panel arrives.
   */
  readonly draft: 'typing' | 'row' | 'row-typed' | 'cell' | null;
  readonly items: readonly SnapshotItem[];
  readonly openId: string;
  /** The rows the view draws, which take focus when asked; one folded away is not among them. */
  readonly onScreen: readonly string[];
}): React.JSX.Element => {
  const { workspace } = useWorkspace();
  // Closed, the panel goes, as the screen takes it away.
  const [open, setOpen] = useState(true);
  const snapshot = useQuery({
    queryKey: projectSnapshotKey(workspace.id, PROJECT.id),
    queryFn: () => Promise.resolve({ projectId: PROJECT.id, items }),
    initialData: { projectId: PROJECT.id, items },
    staleTime: Infinity,
  });
  // The screen's one way of changing items, which the panel shares (as the screen's views do).
  const changes = useOptimisticChanges(PROJECT.id, () => undefined);
  const work: Omit<ProjectWork, 'rights'> = {
    project: PROJECT,
    items: snapshot.data.items,
    members: MEMBERS,
    today: '2026-11-30',
    notes: new Map(),
    movingBack: new Set(),
    changes,
    noProject: false,
    blockedBy: new Map(),
    links: [],
    linkedItems: [],
    blocks: new Map(),
    labels: [],
    fields: [],
    ...held,
  };
  const actions: WorkActions = {
    open: onOpen,
    openLinked: () => undefined,
    finishAnyway: () => undefined,
    // As the screen's own way sends it (`use-row-change.ts`), without the words it says beside a row.
    change: (item, shown, request, then, _byView, seen) => {
      void changes
        .change(item.id, shown, request, seen === undefined ? 'now' : { seen })
        .then((end) => then?.(end.kind === 'settled' ? 'accepted' : 'refused'));
    },
    movedBack: () => undefined,
    noteRefused: () => undefined,
    dismissNote: () => undefined,
    keepNotes: () => undefined,
    view: ROWS,
    ...does,
  };
  // What the screen says the viewer may change, beside the rest (the panel reads a guest from the session itself).
  const rights = { rights: { edit: !guest, containers: false } };
  return (
    <>
      <div data-screen="project" data-testid="canvas">
        {onScreen.map((id, at) => (
          <div
            key={id}
            role="row"
            data-row={id}
            data-item-id={id}
            tabIndex={at === 0 ? 0 : -1}
            onClick={() => {
              onOpen(id);
            }}
          >
            {items.find((each) => each.id === id)?.title}
          </div>
        ))}
        {/* A stage's heading row, as the List draws one: its blank part is the view's space. */}
        <div role="row" data-stage-row="" data-item-id="stage-row" data-testid="stage-row">
          <span>Hazırlık</span>
          <button type="button">Fold Hazırlık</button>
        </div>
        {draft === 'typing' && <input aria-label="New item title" />}
        {(draft === 'row' || draft === 'row-typed') && (
          <form data-draft-row="">
            <input aria-label="New item title" autoFocus={draft === 'row-typed'} />
          </form>
        )}
        {draft === 'cell' && (
          <span data-cell-editor="">
            <input aria-label="Title of OM-12" autoFocus />
          </span>
        )}
      </div>
      {open && (
        <ItemPanel
          itemId={openId}
          work={{ ...work, ...rights }}
          actions={actions}
          order="ready"
          onClose={() => {
            setOpen(false);
            onClose();
          }}
        />
      )}
    </>
  );
};

const draw = async ({
  update = (): Promise<ChangedWorkItem> => Promise.reject(new Error('not asked')),
  current = recordOf(ROW),
  guest = false,
  items = [ROW],
  openId = ROW.id,
  onScreen = [],
  onClose = (): void => undefined,
  onOpen = (): void => undefined,
  api = {},
  storage,
  draft = null,
  held = {},
  does = {},
}: {
  readonly held?: Partial<Pick<ProjectWork, 'blockedBy' | 'blocks' | 'links'>>;
  readonly does?: Partial<WorkActions>;
  readonly draft?: 'typing' | 'row' | 'row-typed' | 'cell' | null;
  /** The browser's storage, when a test draws the page again over the same one (as after a reload). */
  readonly storage?: ClientStorage;
  readonly onOpen?: (itemId: string) => void;
  /** Endpoints the test answers itself, over the ones every panel asks. */
  readonly api?: Partial<Api>;
  readonly update?: (request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>;
  readonly current?: WorkItem;
  readonly guest?: boolean;
  readonly items?: readonly SnapshotItem[];
  readonly openId?: string;
  readonly onScreen?: readonly string[];
  readonly onClose?: () => void;
} = {}): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  asked: UpdateWorkItemRequest[];
}> => {
  const asked: UpdateWorkItemRequest[] = [];
  let reads = 0;
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) =>
      guest
        ? {
            ...membership,
            role: 'member',
            access: { kind: 'guest', historySince: WHEN, expiresAt: null },
          }
        : membership,
    ),
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Harness
          onClose={onClose}
          guest={guest}
          items={items}
          openId={openId}
          onScreen={onScreen}
          onOpen={onOpen}
          draft={draft}
          held={held}
          does={does}
        />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        // The first read is the panel's own; any later one is after a refusal, and finds the item as it is now.
        workItem: () => {
          reads += 1;
          const opened = items.find((each) => each.id === openId) ?? ROW;
          return Promise.resolve(reads === 1 ? recordOf(opened) : current);
        },
        updateWorkItem: (_workspace, _item, request) => {
          asked.push(request);
          return update(request);
        },
        itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
        itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        itemFollow: () => Promise.resolve({ following: false }),
        deleteWorkItem: () => Promise.resolve(null),
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
        ...api,
      }),
      ...(storage === undefined ? {} : { storage }),
    },
  );
  await settle();
  return { view, asked };
};

const panelOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
  view.container.querySelector<HTMLElement>('[data-item-panel]') ?? document.body;

/** The description's field once its editor has come (here the plain stand-in the editor's module is replaced with). */
const descriptionOf = async (
  view: Awaited<ReturnType<typeof renderApp>>,
): Promise<HTMLTextAreaElement> => {
  const panel = panelOf(view);
  // Reached, the field makes its editor there.
  const field = await reachDescription(panel);
  return field;
};

const STALE = new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
const answerOf = (row: SnapshotItem, updatedAt: string): ChangedWorkItem => ({
  ...recordOf(row),
  updatedAt,
  previousUpdatedBy: null,
});

describe('somebody else’s change', () => {
  test('a title both changed: theirs is shown, said on the title, named in the toast, and Use mine sends mine again', async () => {
    const theirs = recordOf(
      { ...ROW, title: 'Ayşe’in başlığı', dueOn: '2026-12-20' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: (request) => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(
              answerOf(
                { ...ROW, title: request.title ?? '', dueOn: '2026-12-20' },
                '2026-11-30T10:00:00.000Z',
              ),
            );
      },
    });
    const panel = within(panelOf(view));
    const title = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
    await person().clear(title);
    await person().type(title, 'Benim başlığım{Enter}');
    await settle();
    expect(asked[0]).toEqual({ title: 'Benim başlığım', expectedUpdatedAt: SEEN_AT });
    // Nothing of theirs is overwritten: their title and due date are what the panel shows.
    expect(title.value).toBe('Ayşe’in başlığı');
    expect(panel.getByRole('button', { name: /^Due: Dec 20/ })).toBeDefined();
    expect(panel.getAllByText('Changed by Ayşe Yılmaz')).toHaveLength(2);
    const toast = view.getByText(
      'Ayşe Yılmaz changed the title and due date while you were editing. Showing theirs.',
    );
    expect(toast).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(asked[1]).toEqual({ title: 'Benim başlığım', expectedUpdatedAt: THEIRS_AT });
    expect(title.value).toBe('Benim başlığım');
  });

  test('a field only they changed is theirs; the person’s own change is sent again at once, with no Use mine', async () => {
    const theirs = recordOf(
      { ...ROW, title: 'Ayşe’in başlığı' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(
              answerOf(
                { ...ROW, title: 'Ayşe’in başlığı', priority: 'high' },
                '2026-11-30T10:00:00.000Z',
              ),
            );
      },
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: /No priority/ }));
    await person().click(view.getByRole('menuitemradio', { name: 'High' }));
    await settle();
    expect(asked).toEqual([
      { priority: 'high', expectedUpdatedAt: SEEN_AT },
      { priority: 'high', expectedUpdatedAt: THEIRS_AT },
    ]);
    expect(
      view.getByText('Ayşe Yılmaz changed the title while you were editing. Showing theirs.'),
    ).toBeDefined();
    expect(view.queryByRole('button', { name: 'Use mine' })).toBeNull();
    expect(panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' }).value).toBe(
      'Ayşe’in başlığı',
    );
    await clearToasts();
  });

  test('somebody’s title under the person’s own last write, from another tab, is asked about and not written over; nobody is named', async () => {
    // Ayşe wrote the title, then the person themselves the due date elsewhere: the item knows the last of the two alone.
    const theirsUnderMine = recordOf(
      { ...ROW, title: 'Ayşe’nin başlığı', dueOn: '2026-12-24' },
      { updatedAt: THEIRS_AT, updatedBy: IDS.me },
    );
    let calls = 0;
    const { view, asked } = await draw({
      current: theirsUnderMine,
      update: (request) => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(
              answerOf({ ...ROW, title: request.title ?? '' }, '2026-11-30T10:00:00.000Z'),
            );
      },
    });
    const title = within(panelOf(view)).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Title',
    });
    await person().clear(title);
    await person().type(title, 'Benim başlığım{Enter}');
    await settle();
    expect(asked).toEqual([{ title: 'Benim başlığım', expectedUpdatedAt: SEEN_AT }]);
    expect(title.value).toBe('Ayşe’nin başlığı');
    expect(view.getByText('Changed elsewhere meanwhile: title and due date')).toBeDefined();
    expect(view.getAllByText('Changed meanwhile')).toHaveLength(2);
    expect(view.queryByText(/^Changed by/)).toBeNull();
    expect(view.queryByText(/while you were editing/)).toBeNull();
    await person().click(view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(asked.at(-1)).toEqual({ title: 'Benim başlığım', expectedUpdatedAt: THEIRS_AT });
    expect(title.value).toBe('Benim başlığım');
  });

  test('the same title given by both is saved: nothing is sent again, nobody is asked', async () => {
    const theirs = recordOf(
      { ...ROW, title: 'Aynı başlık' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    const { view, asked } = await draw({ current: theirs, update: () => Promise.reject(STALE) });
    const title = within(panelOf(view)).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Title',
    });
    await person().clear(title);
    await person().type(title, 'Aynı başlık{Enter}');
    // Enter saves and leaves the person where they were (#3048).
    expectFocusOn(title);
    await settle();
    expect(asked).toHaveLength(1);
    expect(title.value).toBe('Aynı başlık');
    expect(view.queryByText(/while you were editing/)).toBeNull();
  });

  /** Their write reaching the snapshot over the live channel, while the person has a field or a menu open (#1980). */
  const landLive = (
    view: Awaited<ReturnType<typeof draw>>['view'],
    over: Partial<SnapshotItem>,
  ): void => {
    act(() => {
      view.world.client.setQueryData<ProjectSnapshot>(
        projectSnapshotKey(IDS.workspace, PROJECT.id),
        (was) =>
          was === undefined
            ? was
            : {
                ...was,
                items: was.items.map((each) =>
                  each.id === ROW.id
                    ? { ...each, ...over, updatedAt: THEIRS_AT, updatedBy: AYSE.id }
                    : each,
                ),
              },
      );
    });
  };

  test('a menu closed without a choice leaves nothing behind: a change made another way is sent against the item as it then is', async () => {
    const { view, asked } = await draw({
      items: [STAGE, ROW],
      current: recordOf({ ...ROW, priority: 'low' }, { updatedAt: THEIRS_AT, updatedBy: AYSE.id }),
      update: settles(ROW),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Stage: none' }));
    await view.findByRole('listbox', { name: 'Stage' });
    await person().keyboard('{Escape}');
    await settle();
    landLive(view, { priority: 'low' });
    // More's own Move to stage… is made in a moment, with no editor or picker of the panel's open.
    await person().click(panel.getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to stage…' }));
    await person().click(await view.findByRole('option', { name: 'Kira ve tadilat' }));
    await settle();
    expect(asked).toEqual([{ parentId: STAGE.id, expectedUpdatedAt: THEIRS_AT }]);
    await clearToasts();
  });

  test('a menu opened before their write landed: the choice is sent against the item as the menu opened it', async () => {
    const theirs = recordOf(
      { ...ROW, priority: 'low' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    const { view, asked } = await draw({
      current: theirs,
      update: () => Promise.reject(STALE),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: /No priority/ }));
    landLive(view, { priority: 'low' });
    await person().click(view.getByRole('menuitemradio', { name: 'High' }));
    await settle();
    // The snapshot already held their time when the choice was made: the one it was sent against is the one the menu opened at.
    expect(asked).toEqual([{ priority: 'high', expectedUpdatedAt: SEEN_AT }]);
    expect(
      view.getByText('Ayşe Yılmaz changed the priority while you were editing. Showing theirs.'),
    ).toBeDefined();
    await clearToasts();
  });

  // The same for the day, the person and the estimate fields (#1992): opened, their write lands, the person then chooses.
  type Drawn = Awaited<ReturnType<typeof draw>>['view'];
  const typedDay = (view: Drawn, name: string, day: string): Promise<void> =>
    person().type(view.getByRole('textbox', { name }), `${day}{Enter}`);
  for (const [field, open, choose] of [
    ['the due date', /^Due:/, (view: Drawn): Promise<void> => typedDay(view, 'Due', '2026-12-15')],
    [
      'the start',
      'Start: —',
      (view: Drawn): Promise<void> => typedDay(view, 'Start', '2026-12-01'),
    ],
    ['the assignee', /Zeynep Kaya/, (): Promise<void> => person().keyboard('ayş{Enter}')],
    ['the estimate', 'Estimate: —', (): Promise<void> => person().keyboard('2h{Enter}')],
  ] as const) {
    test(`${field} opened before their write landed is sent against the item as it was opened`, async () => {
      let calls = 0;
      const { view, asked } = await draw({
        current: recordOf(
          { ...ROW, priority: 'low' },
          { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
        ),
        update: () => {
          calls += 1;
          return calls === 1
            ? Promise.reject(STALE)
            : Promise.resolve(answerOf(ROW, '2026-11-30T10:00:00.000Z'));
        },
      });
      await person().click(within(panelOf(view)).getByRole('button', { name: open }));
      await settle();
      landLive(view, { priority: 'low' });
      await choose(view);
      await settle();
      expect(asked[0]?.expectedUpdatedAt).toBe(SEEN_AT);
      await clearToasts();
    });
  }

  test('a title being typed when their write to it landed: sent against the item as the field took focus, theirs kept', async () => {
    const theirs = recordOf(
      { ...ROW, dueOn: '2026-12-20' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(
              answerOf(
                { ...ROW, title: 'Benim başlığım', dueOn: '2026-12-20' },
                '2026-11-30T10:00:00.000Z',
              ),
            );
      },
    });
    const panel = within(panelOf(view));
    const title = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
    await person().click(title);
    await person().clear(title);
    await person().type(title, 'Benim başlığım');
    landLive(view, { dueOn: '2026-12-20' });
    await person().type(title, '{Enter}');
    await settle();
    // Refused as stale against what the field opened at; their due date is not the person's field, so the title goes again.
    expect(asked).toEqual([
      { title: 'Benim başlığım', expectedUpdatedAt: SEEN_AT },
      { title: 'Benim başlığım', expectedUpdatedAt: THEIRS_AT },
    ]);
    await clearToasts();
  });

  test('their new title landing while the person types one keeps the person’s words; saved, theirs stands and Use mine is offered (#1991)', async () => {
    const theirs = recordOf(
      { ...ROW, title: 'Ayşe’in başlığı' },
      { updatedAt: THEIRS_AT, updatedBy: AYSE.id },
    );
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: (request) => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(
              answerOf({ ...ROW, title: request.title ?? '' }, '2026-11-30T10:00:00.000Z'),
            );
      },
    });
    const panel = within(panelOf(view));
    const title = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
    await person().click(title);
    await person().clear(title);
    await person().type(title, 'Benim başlığım');
    landLive(view, { title: 'Ayşe’in başlığı' });
    await settle();
    // What the person typed is theirs to save or let go, not taken away by the live channel.
    expect(title.value).toBe('Benim başlığım');
    await person().type(title, '{Enter}');
    await settle();
    expect(asked).toEqual([{ title: 'Benim başlığım', expectedUpdatedAt: SEEN_AT }]);
    // Theirs stands, and the field shows it; Use mine sends the person's again against their write.
    expect(title.value).toBe('Ayşe’in başlığı');
    expect(
      view.getByText('Ayşe Yılmaz changed the title while you were editing. Showing theirs.'),
    ).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(asked[1]).toEqual({ title: 'Benim başlığım', expectedUpdatedAt: THEIRS_AT });
    expect(title.value).toBe('Benim başlığım');
    await clearToasts();
  });

  test('a title not being changed follows their live write, focused or not', async () => {
    const { view } = await draw();
    const panel = within(panelOf(view));
    const title = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
    landLive(view, { title: 'Ayşe’in başlığı' });
    await settle();
    expect(title.value).toBe('Ayşe’in başlığı');
    await person().click(title);
    landLive(view, { title: 'Ayşe’in ikinci başlığı' });
    await settle();
    expect(title.value).toBe('Ayşe’in ikinci başlığı');
    await clearToasts();
  });
});

describe('the description', () => {
  test('a write between that left it alone is no conflict: it is saved again against the item as it is, unsaid', async () => {
    // The person's own estimate moved the item's time; the description the panel read is still the one on the server.
    const moved = recordOf({ ...ROW, estimateMinutes: 90 }, { updatedAt: THEIRS_AT });
    let calls = 0;
    const { view, asked } = await draw({
      current: moved,
      update: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(answerOf(ROW, '2026-11-30T10:00:00.000Z'));
      },
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: THEIRS_AT },
    ]);
    expect(view.queryByText(/while you were editing/)).toBeNull();
  });

  test('changed by somebody else, theirs is shown and named, and Use mine saves the person’s text again', async () => {
    const theirs = recordOf(ROW, {
      body: 'Ayşe’nin açıklaması',
      updatedAt: THEIRS_AT,
      updatedBy: AYSE.id,
    });
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(answerOf(ROW, '2026-11-30T10:00:00.000Z'));
      },
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
    expect((await descriptionOf(view)).value).toBe('Ayşe’nin açıklaması');
    expect(
      view.getByText('Ayşe Yılmaz changed the description while you were editing. Showing theirs.'),
    ).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(asked[1]).toEqual({
      body: 'Üç teklif',
      bodyFormat: 'markdown',
      expectedUpdatedAt: THEIRS_AT,
    });
    await clearToasts();
  });

  test('refused for theirs, the same words typed again over theirs are saved, not taken for already sent (audit L3)', async () => {
    const theirs = recordOf(ROW, {
      body: 'Ayşe’nin açıklaması',
      updatedAt: THEIRS_AT,
      updatedBy: AYSE.id,
    });
    let calls = 0;
    const { view, asked } = await draw({
      current: theirs,
      update: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(STALE)
          : Promise.resolve(answerOf(ROW, '2026-11-30T10:00:00.000Z'));
      },
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    await clearToasts();
    const field = await descriptionOf(view);
    await person().clear(field);
    await person().type(field, 'Üç teklif');
    // Left by closing the panel, which saves what was written: the path that compared with the last text sent.
    await person().click(panel.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: THEIRS_AT },
    ]);
  });

  test('its Save is a control’s 32, the Fitts floor, not a small 28 (audit L11)', async () => {
    const { view } = await draw({ update: settles(ROW) });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    const heights = panel
      .getByRole('button', { name: 'Save' })
      .className.split(' ')
      .filter((each) => each.startsWith('h-'));
    expect(heights).toEqual(['h-control']);
  });
});

describe('while its reads are on their way', () => {
  test('each section stands in its own shape, headed, so nothing under it moves when they land (D-369)', async () => {
    const never = (): Promise<never> => new Promise(() => undefined);
    const { view } = await draw({
      update: settles(ROW),
      api: { workItem: never, itemLinks: never, itemMentions: never, recordMentions: never },
    });
    const panel = within(panelOf(view));
    // The description's heading and the room of its empty field, as the field draws them.
    const description = panel.getByRole('region', { name: 'Description' });
    expect(description.querySelector('[data-description-waiting]')).not.toBeNull();
    // The dependencies' three groups by name, each with the room of its one line, said as loading once (the names are shape).
    const links = panel.getByRole('region', { name: 'Dependencies' });
    expect(within(links).getByRole('status').textContent).toContain('Loading the dependencies');
    expect(
      [...links.querySelectorAll('[aria-hidden="true"] h4')].map((group) => group.textContent),
    ).toEqual(['Blocked by', 'Blocks', 'Related']);
    // Mentions wait in the frame they most often end in: the empty note's.
    const mentions = panel.getByRole('region', { name: 'Mentioned in' });
    expect(within(mentions).getByRole('status')).toBeDefined();
    expect(mentions.querySelector('[data-mentions-waiting]')).not.toBeNull();
  });
});

describe('the start and the estimate', () => {
  test('empty, their dash is in the tertiary ink, as an empty priority’s and stage’s are (one look for no value)', async () => {
    const { view } = await draw({ update: settles(ROW) });
    const panel = within(panelOf(view));
    for (const name of ['Start: —', 'Estimate: —']) {
      const dash = within(panel.getByRole('button', { name })).getByText('—');
      expect(dash.className.split(' '), name).toContain('text-ink-tertiary');
    }
  });

  test('the estimate is typed as the design writes it and sent in minutes; what cannot be read is said', async () => {
    const { view, asked } = await draw({
      update: (request) =>
        Promise.resolve(
          answerOf({ ...ROW, estimateMinutes: request.estimateMinutes ?? null }, THEIRS_AT),
        ),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Estimate: —' }));
    const field = panel.getByRole<HTMLInputElement>('textbox', { name: 'Estimate' });
    await person().type(field, 'yarım gün{Enter}');
    expect(panel.getByRole('alert').textContent).toBe(
      'Write it in hours and minutes, like 6h or 1h 30m.',
    );
    expect(asked).toEqual([]);
    await person().clear(field);
    await person().type(field, '1h 30m{Enter}');
    await settle();
    expect(asked).toEqual([{ estimateMinutes: 90, expectedUpdatedAt: SEEN_AT }]);
    const button = panel.getByRole('button', { name: 'Estimate: 1h 30m' });
    // The field went with its focus: the value it was opened from has it back.
    expectFocusOn(button);
  });

  test('the start is a day picked in place; a start after the due date is refused and said in the picker, not sent', async () => {
    const { view, asked } = await draw({
      update: (request) =>
        Promise.resolve(answerOf({ ...ROW, startsOn: request.startsOn ?? null }, THEIRS_AT)),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Start: —' }));
    const picker = await view.findByRole('dialog', { name: 'Start' });
    // It opens on today, Nov 30; the due date is Dec 10: the days after it are drawn and refused.
    await person().click(within(picker).getByRole('button', { name: 'Next month' }));
    const late = within(picker).getByRole('button', { name: /December 24, 2026/ });
    expect(late.getAttribute('aria-disabled')).toBe('true');
    await person().click(late);
    await person().type(
      within(picker).getByRole('textbox', { name: 'Start' }),
      '24.12.2026{Enter}',
    );
    await settle();
    expect(asked).toEqual([]);
    // A typed day refused is named as read: without a year it may be next year's.
    expect(within(picker).getByRole('alert').textContent).toBe(
      'Read as Thursday, December 24, 2026. The start can’t be after the due date.',
    );
    await person().click(within(picker).getByRole('button', { name: /December 1, 2026/ }));
    await settle();
    expect(asked).toEqual([{ startsOn: '2026-12-01', expectedUpdatedAt: SEEN_AT }]);
    expect(panel.getByRole('button', { name: 'Start: Dec 1' })).toBeDefined();
  });
});

describe('the Add sub-item line', () => {
  test('says why a title cannot be added, under it, and keeps the words (G0a B2)', async () => {
    const { view } = await draw();
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Add sub-item' }));
    const field = panel.getByPlaceholderText('Title of the sub-item');
    await person().keyboard('   {Enter}');
    await settle();
    const alert = panel.getByRole('alert');
    expect(alert.textContent).toBe('This title is only spaces. Write something people can see.');
    expect((field as HTMLInputElement).value).toBe('   ');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe(alert.id);
  });
});

describe('focus', () => {
  test('Escape in the Add sub-item line gives focus back to Add sub-item', async () => {
    const { view } = await draw();
    const panel = within(panelOf(view));
    const add = panel.getByRole('button', { name: 'Add sub-item' });
    await person().click(add);
    expect(document.activeElement?.tagName).toBe('INPUT');
    await person().keyboard('{Escape}');
    expectFocusOn(add);
  });

  test('the panel takes the focus as it opens, to its heading', async () => {
    const { view } = await draw();
    expectFocusOn(panelOf(view).querySelector<HTMLElement>(`#panel-${ROW.id}`));
  });

  test('a List cell’s field being typed in as the panel arrives keeps the focus: the arrival is not a place the person went (#2014)', async () => {
    const { view } = await draw({ draft: 'cell' });
    expectFocusOn(view.getByRole('textbox', { name: 'Title of OM-12' }));
  });

  test('the List’s add line being typed in as the panel arrives keeps the focus, so nothing half-typed is added (#2039)', async () => {
    const { view } = await draw({ draft: 'row-typed' });
    expectFocusOn(view.getByRole('textbox', { name: 'New item title' }));
  });
});

describe('focus when the panel closes', () => {
  const SUB = { ...ROW, id: id(15), number: 15, parentId: ROW.id, depth: 2, title: 'Üç teklif' };

  test('Escape with the item’s row folded away gives focus to the nearest row above it that is drawn', async () => {
    let closed = 0;
    const { view } = await draw({
      items: [ROW, SUB],
      openId: SUB.id,
      onScreen: [ROW.id],
      onClose: () => {
        closed += 1;
      },
    });
    await person().keyboard('{Escape}');
    // The panel slides out, and closes when its slide ends.
    fireEvent.animationEnd(panelOf(view));
    expect(closed).toBe(1);
    await waitFor(() => {
      expectFocusOn(view.getByRole('row', { name: ROW.title }));
    });
  });

  test('Escape from the description, saving what was typed, gives focus to the item’s row (audit 2 L7)', async () => {
    let closed = 0;
    const { view, asked } = await draw({
      onScreen: [ROW.id],
      update: settles(ROW),
      onClose: () => {
        closed += 1;
      },
    });
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().keyboard('{Escape}');
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(closed).toBe(1);
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
    await waitFor(() => {
      expectFocusOn(view.getByRole('row', { name: ROW.title }));
    });
  });
});

describe('its head', () => {
  test('the next and the previous item in the view’s order open from it; at an end its button is off', async () => {
    const opened: string[] = [];
    const { view } = await draw({
      onOpen: (itemId) => {
        opened.push(itemId);
      },
      does: { view: drawnView({ stepItem: (_itemId, by) => (by === 1 ? id(16) : null) }) },
    });
    const panel = within(panelOf(view));
    expect(panel.getByRole<HTMLButtonElement>('button', { name: 'Previous item' }).disabled).toBe(
      true,
    );
    await person().click(panel.getByRole('button', { name: 'Next item' }));
    expect(opened).toEqual([id(16)]);
  });

  test('Copy link puts the item’s address on the clipboard and says so', async () => {
    const { view } = await draw();
    const acting = person();
    await acting.click(within(panelOf(view)).getByRole('button', { name: 'Copy link' }));
    await settle();
    expect(await navigator.clipboard.readText()).toEndWith(
      `/projects/p/${PROJECT.id}?item=${ROW.id}`,
    );
    expect(view.getByText('Link copied')).toBeDefined();
  });

  test('one Escape closes the panel and the tip the keyboard left showing on its button', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    const more = within(panelOf(view)).getByRole('button', { name: 'More' });
    act(() => {
      more.focus();
    });
    await settle();
    expect(document.querySelector('[role="tooltip"]'), 'a tip is showing').not.toBeNull();
    fireEvent.keyDown(more, { key: 'Escape' });
    fireEvent.animationEnd(panelOf(view));
    expect(closed).toBe(1);
  });
});

describe('a click outside the panel', () => {
  /** A press and its click on the view's empty space, as a pointer makes them. */
  const clickCanvas = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<void> => {
    await person().click(view.getByTestId('canvas'));
    fireEvent.animationEnd(panelOf(view));
    await settle();
  };

  test('on the view’s empty space closes it, as Escape does', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    await clickCanvas(view);
    expect(closed).toBe(1);
  });

  test('on a stage’s heading row, away from its controls, closes it: the row is the view’s space (audit F5)', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    await person().click(view.getByRole('button', { name: 'Fold Hazırlık' }));
    await settle();
    expect(closed).toBe(0);
    await person().click(view.getByTestId('stage-row'));
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(closed).toBe(1);
  });

  test('on another row opens that item instead: the panel is not closed first', async () => {
    const NEXT = { ...ROW, id: id(16), number: 16, title: 'Elektrik projesi' };
    let closed = 0;
    const opened: string[] = [];
    const { view } = await draw({
      items: [ROW, NEXT],
      onScreen: [NEXT.id],
      onClose: () => {
        closed += 1;
      },
      onOpen: (itemId) => {
        opened.push(itemId);
      },
    });
    await person().click(view.getByRole('row', { name: NEXT.title }));
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(opened).toEqual([NEXT.id]);
    expect(closed).toBe(0);
  });

  test('inside the panel, or in a menu it opened, keeps it open', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    await person().click(within(panelOf(view)).getByRole('heading', { name: 'Description' }));
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menu'));
    await person().keyboard('{Escape}');
    await settle();
    expect(closed).toBe(0);
  });

  test('while an add line in the view is being typed in leaves the panel open: that click is the line’s', async () => {
    let closed = 0;
    const { view } = await draw({
      draft: 'typing',
      onClose: () => {
        closed += 1;
      },
    });
    await person().click(view.getByRole('textbox', { name: 'New item title' }));
    await clickCanvas(view);
    expect(closed).toBe(0);
    await clickCanvas(view);
    expect(closed).toBe(1);
  });

  test('while the List’s draft row is open leaves the panel open: the row commits or cancels first', async () => {
    let closed = 0;
    const { view } = await draw({
      draft: 'row',
      onClose: () => {
        closed += 1;
      },
    });
    await clickCanvas(view);
    expect(closed).toBe(0);
  });

  test('saves a description being written, as closing with ✕ does', async () => {
    const { view, asked } = await draw({ update: settles(ROW) });
    await person().type(await descriptionOf(view), 'Üç teklif');
    await clickCanvas(view);
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
  });

  test('a save that lands gives the field back to the item: nothing is left to save', async () => {
    // The server keeps what was saved, and reads it back.
    let stored: WorkItem = recordOf(ROW);
    const { view, asked } = await draw({
      update: (request) => {
        if (request.body !== undefined)
          stored = { ...stored, body: request.body, bodyFormat: request.bodyFormat ?? 'plain' };
        return settles(ROW)(request);
      },
      api: { workItem: (): Promise<WorkItem> => Promise.resolve(stored) },
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toHaveLength(1);
    await waitFor(() => {
      expect(panel.queryByRole('button', { name: 'Save' })).toBeNull();
    });
  });

  test('keeps a comment being written for the item, as closing with ✕ does', async () => {
    const storage = memoryStorage();
    const first = await draw({ storage });
    await person().type(
      await within(panelOf(first.view)).findByRole('textbox', { name: 'Comment' }),
      'Cumaya kadar',
    );
    await clickCanvas(first.view);
    first.view.unmount();
    const back = await draw({ storage });
    expect(
      (
        await within(panelOf(back.view)).findByRole<HTMLTextAreaElement>('textbox', {
          name: 'Comment',
        })
      ).value,
    ).toBe('Cumaya kadar');
    back.view.unmount();
    personLeft();
  });
});

describe('a guest', () => {
  test('sees the item but nothing that changes it', async () => {
    const { view } = await draw({ guest: true });
    const panel = within(panelOf(view));
    expect(panel.getByText('Tadilat firması seçimi', { selector: 'p' })).toBeDefined();
    expect(panel.queryByRole('textbox', { name: 'Comment' })).toBeNull();
    expect(panel.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expect(panel.queryByRole('button', { name: /^Due:/ })).toBeNull();
    expect(panel.queryByRole('button', { name: /^Start:/ })).toBeNull();
    expect(panel.queryByRole('button', { name: /^Estimate:/ })).toBeNull();
    expect(panel.queryByRole('button', { name: 'Add sub-item' })).toBeNull();
    expect(panel.queryByRole('button', { name: /^Status of/ })).toBeNull();
    expect(panel.getByText('To do')).toBeDefined();
    // Not "Former member": the project tells who she is.
    expect(panel.getByText('Zeynep Kaya')).toBeDefined();
    await person().click(panel.getByRole('button', { name: 'More' }));
    expect(view.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    expect(view.getByRole('menuitem', { name: 'Copy' })).toBeDefined();
  });
});

/** An answer for any change: the row as asked, at a later time. */
const settles =
  (row: SnapshotItem) =>
  (request: UpdateWorkItemRequest): Promise<ChangedWorkItem> =>
    Promise.resolve(
      answerOf(
        {
          ...row,
          ...(request.title === undefined ? {} : { title: request.title }),
          ...(request.priority === undefined ? {} : { priority: request.priority }),
          ...(request.assigneeId === undefined ? {} : { assigneeId: request.assigneeId }),
          ...(request.status === undefined ? {} : { statusId: request.status }),
          ...(request.parentId === undefined ? {} : { parentId: request.parentId }),
        },
        THEIRS_AT,
      ),
    );

const STAGE: SnapshotItem = {
  ...ROW,
  id: id(1),
  number: 1,
  typeId: STAGE_TYPE,
  title: 'Kira ve tadilat',
  assigneeId: null,
};
const TASK: SnapshotItem = {
  ...ROW,
  id: id(20),
  number: 20,
  parentId: STAGE.id,
  depth: 2,
  title: 'Elektrik projesi',
  estimateMinutes: 360,
  assigneeId: null,
};
const SUB_DONE: SnapshotItem = {
  ...ROW,
  id: id(21),
  number: 21,
  parentId: TASK.id,
  depth: 3,
  title: 'Keşif',
  state: 'done',
  statusId: DONE,
  estimateMinutes: 30,
  dueOn: '2026-11-20',
  assigneeId: AYSE.id,
};
const SUB_LATE: SnapshotItem = {
  ...ROW,
  id: id(22),
  number: 22,
  parentId: TASK.id,
  depth: 3,
  title: 'Pano siparişi',
  estimateMinutes: 90,
  dueOn: '2026-11-25',
  assigneeId: null,
};
const PLACE = [STAGE, TASK, SUB_DONE, SUB_LATE];

describe('what a screen reader is told (#3049)', () => {
  test('the item’s title heads the sections under it, one level above them', async () => {
    const { view } = await draw();
    const panel = within(panelOf(view));
    expect(panel.getByRole('heading', { level: 2, name: ROW.title })).toBeDefined();
  });

  test('beside the page it is complementary content; over it, on a phone, a dialog', async () => {
    const beside = await draw();
    expect(panelOf(beside.view).getAttribute('role')).toBe('complementary');
    beside.view.unmount();
    await onPhone(async () => {
      const { view } = await draw();
      expect(panelOf(view).getAttribute('role')).toBe('dialog');
      // An `aside` may not be given the role.
      expect(panelOf(view).tagName).toBe('DIV');
    });
  });

  test('a date and an estimate are named with all they show, what is said after them included', async () => {
    const { view } = await draw({
      items: PLACE.map((each) => (each.id === TASK.id ? { ...each, dueOn: '2026-11-20' } : each)),
      openId: TASK.id,
    });
    const panel = within(panelOf(view));
    for (const start of [/^Due: Nov 20, /, /^Estimate: 6h, /]) {
      const button = panel.getByRole('button', { name: start });
      const note = button.lastElementChild?.textContent ?? '';
      expect(note).not.toBe('');
      expect(button.getAttribute('aria-label')?.endsWith(`, ${note}`)).toBe(true);
      expect(button.textContent.endsWith(` ${note}`)).toBe(true);
    }
  });
});

describe('where the item is and what is under it', () => {
  test('its stage leads back, its sub-items say how many are done and what their estimates add to, and each opens', async () => {
    const opened: string[] = [];
    const { view } = await draw({
      items: PLACE,
      openId: TASK.id,
      onOpen: (itemId) => opened.push(itemId),
    });
    const panel = within(panelOf(view));
    expect(panel.getByRole('button', { name: 'Estimate: 6h, sub-items add to 2h' })).toBeDefined();
    expect(panel.getByText('sub-items add to 2h')).toBeDefined();
    expect(panel.getByText('1 of 2 done')).toBeDefined();
    await person().click(panel.getByRole('button', { name: 'Kira ve tadilat' }));
    await person().click(panel.getByRole('button', { name: /Keşif/ }));
    expect(opened).toEqual([STAGE.id, SUB_DONE.id]);
  });

  test('a sub-item leads back to the item it is under', async () => {
    const opened: string[] = [];
    const { view } = await draw({
      items: PLACE,
      openId: SUB_LATE.id,
      onOpen: (itemId) => opened.push(itemId),
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'IZM-20' }));
    expect(opened).toEqual([TASK.id]);
  });

  test('a sub-item is added under it; a refused one is said', async () => {
    const made: string[] = [];
    let refuse = false;
    const { view } = await draw({
      api: {
        createWorkItem: (_workspace, input) => {
          made.push(input.title);
          return refuse
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve(
                recordOf({
                  ...ROW,
                  id: id(30),
                  number: 30,
                  parentId: ROW.id,
                  depth: 2,
                  title: input.title,
                }),
              );
        },
      },
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Add sub-item' }));
    await person().keyboard('Keşif yap{Enter}');
    await settle();
    expect(made).toEqual(['Keşif yap']);
    expect(panel.getByRole('button', { name: /Keşif yap/ })).toBeDefined();
    refuse = true;
    await person().keyboard('Teklif al{Enter}');
    await settle();
    expect(view.getByText(/^The item was not added\./)).toBeDefined();
    await clearToasts();
  });

  test('what is typed while a sub-item saves is kept, and sent with the next Enter (G0c CO-P1)', async () => {
    const made: string[] = [];
    const answers: (() => void)[] = [];
    const { view } = await draw({
      api: {
        createWorkItem: (_workspace, input) => {
          made.push(input.title);
          const record = recordOf({
            ...ROW,
            id: id(30 + made.length),
            number: 30 + made.length,
            parentId: ROW.id,
            depth: 2,
            title: input.title,
          });
          // The server answers only when the test says: a slow network.
          return new Promise((resolve) => {
            answers.push(() => {
              resolve(record);
            });
          });
        },
      },
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Add sub-item' }));
    const field = panel.getByRole('textbox', { name: 'Add sub-item' });
    await person().keyboard('Keşif yap{Enter}Teklif al');
    await settle();
    expect((field as HTMLInputElement).value).toBe('Teklif al');
    // The next Enter is not swallowed by the save still on its way.
    await person().keyboard('{Enter}Usta bul');
    await settle();
    expect(made).toEqual(['Keşif yap', 'Teklif al']);
    await act(async () => {
      for (const answer of answers) answer();
      await Promise.resolve();
    });
    await settle();
    expect((field as HTMLInputElement).value).toBe('Usta bul');
  });
});

describe('its properties', () => {
  test('status by a number key or a choice, assignee, and a refused change said in the panel', async () => {
    let refuse = false;
    const { view, asked } = await draw({
      update: (request) =>
        refuse ? Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')) : settles(ROW)(request),
    });
    const panel = within(panelOf(view));
    // Opened by a click, its choices answer their number keys.
    await person().click(panel.getByRole('button', { name: /^Status of/ }));
    await person().keyboard('2');
    await settle();
    await person().click(panel.getByRole('button', { name: /^Status of/ }));
    expect(groupNameOf(view.getByRole('menuitemradio', { name: /To do/ }))).toBe('Status');
    await person().click(view.getByRole('menuitemradio', { name: /To do/ }));
    await settle();
    await person().click(panel.getByRole('button', { name: /Zeynep Kaya/ }));
    await person().click(await view.findByRole('option', { name: 'Nobody' }));
    await settle();
    await person().click(panel.getByRole('button', { name: 'Nobody' }));
    // The picker finds by typed letters, Turkish i's alike, and Enter takes the first found.
    await view.findByRole('combobox', { name: 'Assignee' });
    await person().keyboard('ayş{Enter}');
    await settle();
    expect(asked).toEqual([
      { status: DONE, expectedUpdatedAt: SEEN_AT },
      { status: TODO, expectedUpdatedAt: THEIRS_AT },
      { assigneeId: null, expectedUpdatedAt: THEIRS_AT },
      { assigneeId: AYSE.id, expectedUpdatedAt: THEIRS_AT },
    ]);
    refuse = true;
    await person().click(panel.getByRole('button', { name: /No priority/ }));
    await person().click(view.getByRole('menuitemradio', { name: 'Low' }));
    await settle();
    expect(panel.getByRole('alert')).toBeDefined();
  });

  test('Escape puts back a title, a day or an estimate being typed; a title of only spaces is put back', async () => {
    const { view, asked } = await draw({ update: settles(ROW) });
    const panel = within(panelOf(view));
    const title = panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' });
    await person().type(title, ' yeni');
    await person().keyboard('{Escape}');
    expect(title.value).toBe('Tadilat firması seçimi');
    title.setSelectionRange(0, title.value.length);
    await person().keyboard('   ');
    await person().click(panel.getByRole('button', { name: /^Due:/ }));
    expect(title.value).toBe('Tadilat firması seçimi');
    await person().keyboard('{Escape}');
    expect(panel.getByRole('button', { name: 'Due: Dec 10' })).toBeDefined();
    await person().click(panel.getByRole('button', { name: 'Start: —' }));
    await person().keyboard('{Escape}');
    await person().click(panel.getByRole('button', { name: 'Estimate: —' }));
    await person().keyboard('2h{Escape}');
    expect(panel.getByRole('button', { name: 'Estimate: —' })).toBeDefined();
    expect(asked).toEqual([]);
  });

  test('a due date before the start is said, not sent; an estimate over 999 hours is said; leaving the field saves it', async () => {
    const { view, asked } = await draw({
      items: [{ ...ROW, startsOn: '2026-12-05' }],
      update: settles(ROW),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: /^Due:/ }));
    const picker = await view.findByRole('dialog', { name: 'Due' });
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), '2026-12-01{Enter}');
    await settle();
    expect(within(picker).getByRole('alert').textContent).toBe(
      'Read as Tuesday, December 1, 2026. The start can’t be after the due date.',
    );
    await person().keyboard('{Escape}');
    await person().click(panel.getByRole('button', { name: 'Estimate: —' }));
    await person().keyboard('1000h{Enter}');
    expect(panel.getByText('An estimate can be at most 999 hours.')).toBeDefined();
    await person().clear(panel.getByRole('textbox', { name: 'Estimate' }));
    await person().keyboard('2h');
    await person().tab();
    await settle();
    expect(asked).toEqual([{ estimateMinutes: 120, expectedUpdatedAt: SEEN_AT }]);
  });

  test('the due date is a day picked in place, and sent', async () => {
    const { view, asked } = await draw({
      update: (request) =>
        Promise.resolve(answerOf({ ...ROW, dueOn: request.dueOn ?? null }, THEIRS_AT)),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Due: Dec 10' }));
    const picker = await view.findByRole('dialog', { name: 'Due' });
    await person().click(within(picker).getByRole('button', { name: /December 15, 2026/ }));
    await settle();
    expect(asked).toEqual([{ dueOn: '2026-12-15', expectedUpdatedAt: SEEN_AT }]);
    expect(panel.getByRole('button', { name: 'Due: Dec 15' })).toBeDefined();
  });

  test('what it waits on and what waits on it are counted beside its status, and nothing where there is none', async () => {
    const PERMIT = { id: id(9), key: 'IZM-9', title: 'Belediye izni', project: null };
    const chips = (view: Awaited<ReturnType<typeof renderApp>>): (string | null)[] =>
      [...panelOf(view).querySelectorAll('[data-chip]')].map((chip) => chip.textContent);
    const waiting = await draw({
      held: {
        blockedBy: new Map([[ROW.id, { count: 2, first: PERMIT, names: [PERMIT] }]]),
        blocks: new Map([[ROW.id, 3]]),
      },
    });
    expect(chips(waiting.view)).toEqual(['Blocked2', 'Blocks3']);
    waiting.view.unmount();
    const free = await draw();
    expect(chips(free.view)).toEqual([]);
  });

  test('a finish refused over an open blocker is said with the way to it and Finish anyway; the next change takes them away', async () => {
    const BLOCKER = {
      id: id(9),
      projectId: PROJECT.id,
      key: 'IZM-9',
      title: 'Belediye izni',
      archived: false,
    };
    const opened: unknown[] = [];
    const finished: unknown[] = [];
    let refuse = true;
    const { view } = await draw({
      update: (request) =>
        refuse ? Promise.reject(blockedRefusal([BLOCKER], 1, true)) : settles(ROW)(request),
      does: {
        openLinked: (...to) => {
          opened.push(to);
        },
        finishAnyway: (itemId, refusal) => {
          finished.push([itemId, refusal.request]);
        },
      },
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: /^Status of/ }));
    await person().keyboard('2');
    await settle();
    const said = within(panel.getByRole('alert'));
    await person().click(said.getByRole('button', { name: 'Open IZM-9' }));
    await person().click(said.getByRole('button', { name: 'Finish anyway…' }));
    expect(opened).toEqual([[BLOCKER.id, PROJECT.id]]);
    expect(finished).toEqual([[ROW.id, { status: DONE }]]);
    refuse = false;
    await person().click(panel.getByRole('button', { name: /No priority/ }));
    await person().click(view.getByRole('menuitemradio', { name: 'Low' }));
    await settle();
    expect(panel.queryByRole('alert')).toBeNull();
    expect(panel.queryByRole('button', { name: 'Finish anyway…' })).toBeNull();
  });

  test('an assignee no longer a member is said as one', async () => {
    const { view } = await draw({
      items: [{ ...ROW, assigneeId: '00000000-0000-4000-8000-0000000000f9' }],
    });
    expect(within(panelOf(view)).getByText('Assigned to a former member')).toBeDefined();
  });
});

describe('the description while a save is on its way (audit F3)', () => {
  /** An answer the test gives when it chooses. */
  const held = (): {
    readonly update: (request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>;
    readonly answer: (request: UpdateWorkItemRequest, at: string) => void;
  } => {
    const waiting: ((value: ChangedWorkItem) => void)[] = [];
    return {
      update: () =>
        new Promise<ChangedWorkItem>((resolve) => {
          waiting.push(resolve);
        }),
      answer: (request, at): void => {
        waiting.shift()?.({ ...answerOf(ROW, at), body: request.body ?? '' });
      },
    };
  };

  test('what is typed after Save, before its answer, is sent when the panel closes: nothing typed is lost', async () => {
    const hold = held();
    const { view, asked } = await draw({ update: hold.update });
    const panel = within(panelOf(view));
    const field = await descriptionOf(view);
    await person().type(field, ' bir');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await person().type(field, ' iki');
    await person().click(panel.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    await settle();
    hold.answer(asked[0] ?? {}, '2026-11-30T10:00:00.000Z');
    await settle();
    hold.answer(asked[1] ?? {}, '2026-11-30T10:01:00.000Z');
    await settle();
    expect(asked.map((each) => each.body)).toEqual([' bir', ' bir iki']);
    expect(asked[1]?.expectedUpdatedAt).toBe('2026-11-30T10:00:00.000Z');
  });

  test('what is typed while a save is on its way stays in the field when the answer comes, still to be saved, with no conflict said', async () => {
    const hold = held();
    // Read again after its answer, the item is as the save left it.
    const { view, asked } = await draw({
      update: hold.update,
      current: recordOf(ROW, { body: ' bir', updatedAt: '2026-11-30T10:00:00.000Z' }),
    });
    const panel = within(panelOf(view));
    const field = await descriptionOf(view);
    await person().type(field, ' bir');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await person().type(field, ' iki');
    hold.answer(asked[0] ?? {}, '2026-11-30T10:00:00.000Z');
    await settle();
    expect(panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description' }).value).toBe(
      ' bir iki',
    );
    expect(panel.getByRole('button', { name: 'Save' })).toBeDefined();
    expect(view.queryByText(/changed the description/)).toBeNull();
  });
});

describe('a description’s save is one of the person’s own writes (#1992)', () => {
  const SAVED_AT = '2026-11-30T10:00:00.000Z';
  const written = { body: ' bir', bodyFormat: 'markdown' } as const;

  /** The description saved by leaving it for the priority menu, its answer held until the test gives it. */
  const leftForTheMenu = async (): Promise<{
    view: Awaited<ReturnType<typeof renderApp>>;
    asked: UpdateWorkItemRequest[];
    answer: () => Promise<void>;
    priority: () => HTMLElement;
  }> => {
    let give: ((value: ChangedWorkItem) => void) | undefined;
    const { view, asked } = await draw({
      update: (request) =>
        request.body === undefined
          ? Promise.resolve(answerOf({ ...ROW, priority: 'high' }, '2026-11-30T10:01:00.000Z'))
          : new Promise<ChangedWorkItem>((resolve) => {
              give = resolve;
            }),
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), ' bir');
    await person().click(panel.getByRole('button', { name: /No priority/ }));
    await settle();
    return {
      view,
      asked,
      answer: async (): Promise<void> => {
        give?.({ ...answerOf(ROW, SAVED_AT), body: ' bir' });
        await settle();
      },
      priority: (): HTMLElement => panel.getByRole('button', { name: /priority|High/i }),
    };
  };

  test('chosen before the description’s answer: sent after it, against it, and shown all along', async () => {
    const { view, asked, answer, priority } = await leftForTheMenu();
    await person().click(view.getByRole('menuitemradio', { name: 'High' }));
    await settle();
    expect(asked).toEqual([{ ...written, expectedUpdatedAt: SEEN_AT }]);
    expect(priority().textContent).toContain('High');
    await answer();
    // The answer's row, written before the choice, is laid under it.
    expect(priority().textContent).toContain('High');
    expect(asked).toEqual([
      { ...written, expectedUpdatedAt: SEEN_AT },
      { priority: 'high', expectedUpdatedAt: SAVED_AT },
    ]);
    expect(view.queryByText(/while you were editing/)).toBeNull();
  });

  test('chosen from a menu opened before the answer came: sent against it, the menu left open by it', async () => {
    const { view, asked, answer } = await leftForTheMenu();
    await answer();
    await person().click(view.getByRole('menuitemradio', { name: 'High' }));
    await settle();
    expect(asked).toEqual([
      { ...written, expectedUpdatedAt: SEEN_AT },
      { priority: 'high', expectedUpdatedAt: SAVED_AT },
    ]);
  });
});

describe('a description over the limit as the panel closes (audit F4)', () => {
  test('is not dropped unsaid: a toast says it was not saved and offers to copy it, and it is there when the item opens again', async () => {
    const long = {
      workItem: (): Promise<WorkItem> =>
        Promise.resolve(recordOf(ROW, { body: 'a'.repeat(WORK_ITEM_BODY_MAX) })),
    };
    const { view, asked } = await draw({ update: settles(ROW), api: long });
    await person().type(await descriptionOf(view), 'b');
    await person().click(
      within(panelOf(view)).getAllByRole('button', { name: 'Close' })[0] ?? document.body,
    );
    // The panel goes once its slide out ends.
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(asked).toEqual([]);
    expect(view.getAllByText(/^The description wasn.t saved/).length).toBeGreaterThan(0);
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        // A browser that refuses the copy is no failure of the panel's: the toast has done what it can.
        writeText: (text: string): Promise<void> => {
          copied.push(text);
          return Promise.reject(new Error('the browser refused the clipboard'));
        },
      },
    });
    const copy = view.getAllByText('Copy it').find((each) => each.tagName === 'BUTTON');
    expect(copy).toBeDefined();
    fireEvent.click(copy ?? document.body);
    expect(copied).toEqual([`${'a'.repeat(WORK_ITEM_BODY_MAX)}b`]);
    await clearToasts();
    view.unmount();
    const again = await draw({ update: settles(ROW), api: long });
    const kept = await descriptionOf(again.view);
    expect(kept.value).toHaveLength(WORK_ITEM_BODY_MAX + 1);
    // Shortened, it is saved, and no longer kept.
    await person().type(kept, '{Backspace}{Backspace}');
    await person().click(
      within(panelOf(again.view)).getAllByRole('button', { name: 'Save' })[0] ?? document.body,
    );
    await settle();
    expect(again.asked).toHaveLength(1);
    again.view.unmount();
  });
});

describe('a description written before the editor (D-384, plain)', () => {
  test('is drawn as typed for a reader: its marks are words, its line breaks kept', async () => {
    const body = 'Call __init__ then\n# not a heading';
    const { view } = await draw({
      guest: true,
      api: { workItem: () => Promise.resolve(recordOf(ROW, { body, bodyFormat: 'plain' })) },
    });
    await waitFor(() => {
      expect(panelOf(view).querySelector('[data-description-body]')?.textContent).toBe(body);
    });
    expect(
      panelOf(view).querySelector('[data-description-body] strong, [data-description-body] h1'),
    ).toBeNull();
  });

  test('opened and left untouched, saves nothing and offers no Save', async () => {
    const body = 'Call __init__ then f(*args).';
    const { view, asked } = await draw({
      update: settles(ROW),
      api: { workItem: () => Promise.resolve(recordOf(ROW, { body, bodyFormat: 'plain' })) },
    });
    await descriptionOf(view);
    expect(within(panelOf(view)).queryByRole('button', { name: 'Save' })).toBeNull();
    await person().click(
      within(panelOf(view)).getAllByRole('button', { name: 'Close' })[0] ?? document.body,
    );
    await settle();
    expect(asked).toEqual([]);
  });

  test('edited, is saved as Markdown that reads as the words did, and says so', async () => {
    const body = 'Call __init__';
    const { view, asked } = await draw({
      update: settles(ROW),
      api: { workItem: () => Promise.resolve(recordOf(ROW, { body, bodyFormat: 'plain' })) },
    });
    const field = await descriptionOf(view);
    await person().type(field, ' now');
    await person().click(
      within(panelOf(view)).getAllByRole('button', { name: 'Close' })[0] ?? document.body,
    );
    await settle();
    expect(asked).toEqual([
      {
        body: `${plainAsMarkdown(body) ?? ''} now`,
        bodyFormat: 'markdown',
        expectedUpdatedAt: SEEN_AT,
      },
    ]);
  });
});

describe('the description, left unsaved (G0c UX-H1)', () => {
  test('is saved when the panel is closed with ✕', async () => {
    const { view, asked } = await draw({ update: settles(ROW) });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
  });

  test('is saved when the focus leaves it, once, and Save after is not a second write', async () => {
    const { view, asked } = await draw({ update: settles(ROW) });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
  });

  test('one that cannot be saved as the panel closes is kept, and is there when the item opens again', async () => {
    const { view, asked } = await draw({
      update: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'Taslak');
    await person().click(panel.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    await settle();
    expect(asked).toHaveLength(1);
    expect(view.getByText(/^The change was not saved\./)).toBeDefined();
    await clearToasts();
    view.unmount();
    const again = await draw({ update: settles(ROW) });
    expect(
      within(panelOf(again.view)).getByRole<HTMLTextAreaElement>('textbox', {
        name: 'Description',
      }).value,
    ).toBe('Taslak');
    again.view.unmount();
  });
});

describe('a description kept from an earlier opening (G0c UX-H1)', () => {
  test('is saved against the item as it was when it was written: a change by somebody else since is shown, never overwritten', async () => {
    const first = await draw({
      update: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    await person().type(await descriptionOf(first.view), 'Benim taslağım');
    await person().click(
      within(panelOf(first.view)).getAllByRole('button', { name: 'Close' })[0] ?? document.body,
    );
    await settle();
    await clearToasts();
    first.view.unmount();
    // Ayşe wrote a description meanwhile; the person opens the item again and leaves it.
    const theirs = recordOf(ROW, {
      body: 'Ayşe’nin açıklaması',
      updatedAt: THEIRS_AT,
      updatedBy: AYSE.id,
    });
    const again = await draw({
      update: () => Promise.reject(STALE),
      api: { workItem: () => Promise.resolve(theirs) },
    });
    const panel = within(panelOf(again.view));
    expect((await descriptionOf(again.view)).value).toBe('Benim taslağım');
    await person().click(panel.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    // The panel leaves once its slide out ends (the field never had the focus, so no blur saved it first).
    fireEvent.animationEnd(panelOf(again.view));
    await settle();
    expect(again.asked).toEqual([
      { body: 'Benim taslağım', bodyFormat: 'markdown', expectedUpdatedAt: SEEN_AT },
    ]);
    expect(
      again.view.getByText(
        'Ayşe Yılmaz changed the description while you were editing. Showing theirs.',
      ),
    ).toBeDefined();
    await clearToasts();
    again.view.unmount();
  });
});

describe('the description, read (D-384)', () => {
  test('a guest reads it formatted, and a link that is not http, https or mailto is only words', async () => {
    const body = 'Bkz. [şartname](https://example.com/a) ve [bu](javascript:alert(1)) **önemli**';
    const { view } = await draw({
      guest: true,
      api: {
        workItem: () => Promise.resolve(recordOf(ROW, { body, bodyFormat: 'markdown' })),
      },
    });
    const panel = panelOf(view);
    await waitFor(() => {
      expect(panel.querySelector('[data-description-body] strong')?.textContent).toBe('önemli');
    });
    const links = [...panel.querySelectorAll('[data-description-body] a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://example.com/a']);
    expect(panel.querySelector('[data-description-body]')?.textContent).toContain('bu');
    expect(within(panel).queryByRole('textbox', { name: 'Description' })).toBeNull();
  });

  test('plain words written before keep every character and their line breaks', async () => {
    const body = 'Satır bir\nSatır iki';
    const { view } = await draw({
      guest: true,
      api: { workItem: () => Promise.resolve(recordOf(ROW, { body })) },
    });
    await waitFor(() => {
      expect(panelOf(view).querySelector('[data-description-body]')?.textContent).toBe(body);
    });
  });
});

describe('the description, when it cannot be saved', () => {
  test('one too long is said under it and cannot be saved', async () => {
    const { view } = await draw({
      api: {
        workItem: () => Promise.resolve(recordOf(ROW, { body: 'a'.repeat(WORK_ITEM_BODY_MAX) })),
      },
    });
    const panel = within(panelOf(view));
    await person().type(await descriptionOf(view), 'b');
    expect(panel.getByRole('alert').textContent).toMatch(/^The details are at most/);
    expect(panel.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    // Put back as it was, it leaves nothing kept for the next opening.
    await person().keyboard('{Backspace}');
  });

  test('a refusal, an item that cannot be read again, and a save that never settles are each said', async () => {
    const refused = (failure: ApiError) => (): Promise<ChangedWorkItem> => Promise.reject(failure);
    const kept = /^The description wasn’t saved\. Your text is kept here/;
    for (const [update, current, said] of [
      [
        refused(new ApiError(0, 'NETWORK', 'offline')),
        recordOf(ROW),
        /^The change was not saved\./,
      ],
      [refused(STALE), null, kept],
      [refused(STALE), recordOf(ROW, { updatedAt: THEIRS_AT }), kept],
    ] as const) {
      let reads = 0;
      const { view } = await draw({
        update,
        api: {
          workItem: () => {
            reads += 1;
            return reads === 1 || current !== null
              ? Promise.resolve(current ?? recordOf(ROW))
              : Promise.reject(new ApiError(0, 'NETWORK', 'offline'));
          },
        },
      });
      const panel = within(panelOf(view));
      await person().type(await descriptionOf(view), 'Not');
      await person().click(panel.getByRole('button', { name: 'Save' }));
      await settle();
      expect(view.getByText(said)).toBeDefined();
      await clearToasts();
      view.unmount();
      forgetUnsavedDescriptions();
    }
  });
});

describe('what More does', () => {
  test('Move under… lists No stage, then the stages in the plan’s order with what is under them; typing finds one (G0c)', async () => {
    const plan = { ...STAGE, id: id(2), number: 2, title: 'Planlama' };
    const handover = { ...STAGE, id: id(5), number: 5, title: 'Teslim' };
    const trial = { ...STAGE, id: id(4), number: 4, title: 'Deneme' };
    const prepare = { ...STAGE, id: id(3), number: 3, title: 'Hazırlık' };
    const inTrial = {
      ...ROW,
      id: id(30),
      number: 30,
      parentId: trial.id,
      depth: 2,
      title: 'Pilot',
    };
    // Made in one instant, the stages' ids are in no order the plan has: the numbers are the plan's.
    const { view, asked } = await draw({
      items: [handover, trial, plan, inTrial, prepare, ROW],
      update: settles(ROW),
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move under…' }));
    const list = await view.findByRole('listbox', { name: 'Move under…' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['No stage', 'Planlama', 'Hazırlık', 'Deneme', 'Pilot', 'Teslim']);
    await person().keyboard('tes{Enter}');
    await settle();
    expect(asked.map(({ parentId }) => parentId)).toEqual([handover.id]);
    expect(view.getByText('Moved IZM-14 to Teslim')).toBeDefined();
    // The focus goes back to More, which opened it.
    expectFocusOn(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await clearToasts();
  });

  test('its Stage is a choice of the stages, in the plan’s order (G0c PM-6)', async () => {
    const plan = { ...STAGE, id: id(2), number: 2, title: 'Planlama' };
    const handover = { ...STAGE, id: id(5), number: 5, title: 'Teslim' };
    const { view, asked } = await draw({ items: [handover, plan, ROW], update: settles(ROW) });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'Stage: none' }));
    const list = await view.findByRole('listbox', { name: 'Stage' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['No stage', 'Planlama', 'Teslim']);
    await person().click(within(list).getByRole('option', { name: 'Planlama' }));
    await settle();
    expect(asked.map(({ parentId }) => parentId)).toEqual([plan.id]);
    await clearToasts();
  });

  test('its Stage, closed and opened again, lists the stages again', async () => {
    const plan = { ...STAGE, id: id(2), number: 2, title: 'Planlama' };
    const { view } = await draw({ items: [plan, ROW] });
    const stage = within(panelOf(view)).getByRole('button', { name: 'Stage: none' });
    await person().click(stage);
    expect(await view.findByRole('option', { name: 'Planlama' })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    expect(view.queryByRole('listbox', { name: 'Stage' })).toBeNull();
    await person().click(stage);
    const list = await view.findByRole('listbox', { name: 'Stage' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['No stage', 'Planlama']);
  });

  test('Move under… is not offered where nothing may hold the item: a finished stage is no place', async () => {
    const finished = { ...STAGE, state: 'done' as const, statusId: DONE };
    const { view } = await draw({ items: [finished, ROW] });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    expect(await view.findByRole('menuitem', { name: 'Copy' })).toBeDefined();
    expect(view.queryByRole('menuitem', { name: 'Move under…' })).toBeNull();
  });

  test('moves the item under a container, says so with Undo, which moves it back', async () => {
    const { view, asked } = await draw({ items: [STAGE, ROW], update: settles(ROW) });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move under…' }));
    await person().click(await view.findByRole('option', { name: 'Kira ve tadilat' }));
    await settle();
    expect(view.getByText('Moved IZM-14 to Kira ve tadilat')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(asked.map(({ parentId }) => parentId)).toEqual([STAGE.id, null]);
    await clearToasts();
  });

  test('Move under… sets a deeper place in by its indent, not by dots in its name (G0a audit B7c)', async () => {
    const task = { ...ROW, id: id(16), number: 16, parentId: STAGE.id, depth: 2, title: 'Ölçüm' };
    const { view } = await draw({ items: [STAGE, task, ROW], update: settles(ROW) });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move under…' }));
    const under = await view.findByRole('option', { name: 'Ölçüm' });
    expect(under.textContent).toBe('Ölçüm');
    expect(under.className).toContain('pl-6');
    expect(view.getByRole('option', { name: 'Kira ve tadilat' }).className).not.toContain('pl-6');
    await person().keyboard('{Escape}');
    await clearToasts();
  });

  test('a move the server refuses is never said as made: no Moved, no Undo, only the refusal (G0 M3)', async () => {
    const { view } = await draw({
      items: [STAGE, ROW],
      update: () => Promise.reject(new ApiError(409, 'CONTAINER_DONE', 'done')),
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move under…' }));
    await person().click(await view.findByRole('option', { name: 'Kira ve tadilat' }));
    await settle();
    expect(view.queryByText(/^Moved IZM-14/)).toBeNull();
    expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(panelOf(view).textContent).toContain('What it is under is done. Reopen that first.');
    await clearToasts();
  });

  test('moves a task back to the top of the project, and says so', async () => {
    const { view, asked } = await draw({ items: PLACE, openId: TASK.id, update: settles(TASK) });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move under…' }));
    await person().click(await view.findByRole('option', { name: 'No stage' }));
    await settle();
    expect(asked.map(({ parentId }) => parentId)).toEqual([null]);
    expect(view.getByText('Moved IZM-20 to No stage')).toBeDefined();
    await clearToasts();
  });

  // Where a move that is made is said is the screen's to hold (`item-move-to-project.test.tsx`): the panel closes with it.
  test('a move to another project that is refused is said, and the panel stays on the item', async () => {
    const other = { projectId: id(701), name: 'Ofis taşıma' } as OverviewRow;
    const { view } = await draw({
      api: {
        projectOverview: () =>
          Promise.resolve({ rows: [other], noProjectCount: 0, myOpenCount: 0 }),
        updateWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
      },
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to project…' }));
    await person().click(view.getByRole('menuitem', { name: 'Ofis taşıma' }));
    await settle();
    expect(view.getByText(/^The change was not saved\./)).toBeDefined();
    expect(within(panelOf(view)).getAllByText(ROW.title).length).toBeGreaterThan(0);
  });

  test('a blocked item’s move refused to a member, in a project with no lead, names an owner or an admin alone, once; the item stays here and the panel open', async () => {
    const other = { projectId: id(702), name: 'Depo' } as OverviewRow;
    const blocker = { ...ROW, id: id(703), state: 'open' } as const;
    const { view } = await draw({
      items: [ROW, blocker],
      held: { links: [{ id: id(704), kind: 'blocks', sourceId: blocker.id, targetId: ROW.id }] },
      api: {
        projectOverview: () =>
          Promise.resolve({ rows: [other], noProjectCount: 0, myOpenCount: 0 }),
        updateWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'blocked')),
      },
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to project…' }));
    await person().click(view.getByRole('menuitem', { name: 'Depo' }));
    await settle();
    const words =
      'The change was not saved. Only an owner or an admin can move an item that is blocked.';
    expect(view.getAllByText(words)).toHaveLength(1);
    expect(panelOf(view)).toBeDefined();
    expect(within(panelOf(view)).queryByText(/^Moved to/)).toBeNull();
    await clearToasts();
  });

  test('a delete refused because the item holds back open work says who may delete it (D-378)', async () => {
    const { view } = await draw({
      api: { deleteWorkItem: () => Promise.reject(blockingLeadRefusal('delete')) },
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(
      view.getByText(
        'The item was not deleted. This holds back open work. Only the lead of each project involved, an owner or an admin can delete it.',
      ),
    ).toBeDefined();
    expect(panelOf(view)).toBeDefined();
    await clearToasts();
  });

  test('a move refused because the item holds back open work, in a project with no lead, names an owner or an admin alone (D-378)', async () => {
    const other = { projectId: id(702), name: 'Depo' } as OverviewRow;
    const { view } = await draw({
      api: {
        projectOverview: () =>
          Promise.resolve({ rows: [other], noProjectCount: 0, myOpenCount: 0 }),
        updateWorkItem: () => Promise.reject(blockingLeadRefusal('move', true)),
      },
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Move to project…' }));
    await person().click(view.getByRole('menuitem', { name: 'Depo' }));
    await settle();
    // Said in G2's words: it stays in its project, and with no lead only an owner or an admin may move it out.
    expect(
      view.getAllByText(
        /^The change was not saved\. IZM-\d+ holds open work back, so it stays in .+\. Only an owner or an admin can move it out\.$/,
      ),
    ).toHaveLength(1);
    await clearToasts();
  });

  test('a delete that fails is said, and the item stays open', async () => {
    const { view } = await draw({
      api: {
        deleteWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
        trashedItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'in use')),
      },
    });
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(view.getByText(/^The item was not deleted\./)).toBeDefined();
    expect(panelOf(view)).toBeDefined();
    await clearToasts();
  });
});

describe('an item that cannot be shown', () => {
  test('one no longer there says so', async () => {
    const { view } = await draw({
      items: [],
      api: { workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')) },
    });
    expect(within(panelOf(view)).getByRole('status').textContent).toMatch(
      /^This item is no longer available\./,
    );
  });

  test('one whose details could not be read says why where its description goes', async () => {
    const { view } = await draw({
      api: { workItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')) },
    });
    const panel = within(panelOf(view));
    expect(panel.getByRole('textbox', { name: 'Title' })).toBeDefined();
    expect(panel.queryByRole('textbox', { name: 'Description' })).toBeNull();
  });
});

describe('a comment being written (r2 M2)', () => {
  // One browser storage for each test, the same across its draws: the comment is kept there.
  let storage = memoryStorage();
  afterEach(() => {
    storage = memoryStorage();
    personLeft();
  });
  const OTHER: SnapshotItem = { ...ROW, id: id(15), number: 15, title: 'Kira sözleşmesi' };
  const commentOf = (view: Awaited<ReturnType<typeof renderApp>>): Promise<HTMLTextAreaElement> =>
    within(panelOf(view)).findByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' });

  test('Escape leaves a box that holds words, not the panel, focus staying in it; the next Escape closes it', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    const field = await commentOf(view);
    await person().type(field, 'Işıl, VIP misafirleri ayrı sekmeye al');
    await person().keyboard('{Escape}');
    // A panel that closes slides out, and closes when its slide ends.
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(closed).toBe(0);
    expect(field.value).toBe('Işıl, VIP misafirleri ayrı sekmeye al');
    expect(document.activeElement === field).toBe(false);
    expect(panelOf(view).contains(document.activeElement)).toBe(true);
    await person().keyboard('{Escape}');
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(closed).toBe(1);
    view.unmount();
  });

  test('Escape in an empty box closes the panel, as anywhere in it', async () => {
    let closed = 0;
    const { view } = await draw({
      onClose: () => {
        closed += 1;
      },
    });
    await person().click(await commentOf(view));
    await person().keyboard('{Escape}');
    fireEvent.animationEnd(panelOf(view));
    await settle();
    expect(closed).toBe(1);
    view.unmount();
  });

  test('closed with ✕, or left for another item, it is there when the item opens again, and only there', async () => {
    const first = await draw({ items: [ROW, OTHER], storage });
    await person().type(await commentOf(first.view), 'Üç teklifi cumaya kadar topla');
    await person().click(
      within(panelOf(first.view)).getAllByRole('button', { name: 'Close' })[0] ?? document.body,
    );
    await settle();
    first.view.unmount();

    const other = await draw({ items: [ROW, OTHER], openId: OTHER.id, storage });
    expect((await commentOf(other.view)).value).toBe('');
    other.view.unmount();

    const back = await draw({ items: [ROW, OTHER], storage });
    expect((await commentOf(back.view)).value).toBe('Üç teklifi cumaya kadar topla');
    back.view.unmount();
  });
});
