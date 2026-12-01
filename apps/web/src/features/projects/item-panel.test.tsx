/**
 * The item panel (approved design, 2026-11-30): a change is sent against the item as the panel showed it, so somebody
 * else's write is never overwritten unseen — their value is shown, "Changed by …" sits on each field they changed, the toast
 * names those fields, and Use mine sends the person's value again; the start and the estimate are changed in place, the
 * estimate typed as "1h 30m"; the add line gives focus back to Add sub-item; a guest sees the item but nothing to change it.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  ChangedWorkItem,
  MeResponse,
  ProjectDetail,
  SnapshotItem,
  UpdateWorkItemRequest,
  WorkItem,
  WorkspaceMember,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, NO_PROFILE, WHEN, aSession, aSignedInApi, aUser } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider, useWorkspace } from '../shell/workspace';
import ItemPanel from './item-panel';
import { WorkToaster } from './parts/work-toast';
import { projectSnapshotKey } from './project-store';
import type { ProjectWork } from './views/project-views';

installDom();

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
  types: [{ id: TASK_TYPE, name: 'Task', position: 0, glyph: 'task', contains: false }],
  statuses: [
    { id: TODO, name: 'To do', position: 0, category: 'open', tone: 'neutral', glyph: 'dashed' },
    { id: DONE, name: 'Done', position: 1, category: 'done', tone: 'green', glyph: 'check' },
  ],
  itemCounts: { total: 1, open: 1, done: 0, finishedAt: null },
  people: [ZEYNEP],
};

const ROW: SnapshotItem = {
  id: id(14),
  number: 14,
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
};

const recordOf = (row: SnapshotItem, over: Partial<WorkItem> = {}): WorkItem => ({
  ...row,
  body: '',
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
}: {
  readonly onClose: () => void;
  readonly guest: boolean;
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
  const work: Omit<ProjectWork, 'rights'> = {
    project: PROJECT,
    items: snapshot.data.items,
    members: MEMBERS,
    today: '2026-11-30',
    grouping: null,
    sort: 'created',
    openId,
    open: () => undefined,
    change: () => undefined,
    notes: new Map(),
    movingBack: new Set(),
    movedBack: () => undefined,
    dismissNote: () => undefined,
    focusItem: {
      current: (itemId) => {
        document.querySelector<HTMLElement>(`[data-row="${itemId}"]`)?.focus();
      },
    },
  };
  // What the screen says the viewer may change, beside the rest (the panel reads a guest from the session itself).
  const rights = { rights: { edit: !guest, containers: false } };
  return (
    <>
      <div data-screen="project">
        {onScreen.map((id, at) => (
          <div key={id} role="row" data-row={id} tabIndex={at === 0 ? 0 : -1}>
            {items.find((each) => each.id === id)?.title}
          </div>
        ))}
      </div>
      {open && (
        <ItemPanel
          itemId={openId}
          work={{ ...work, ...rights }}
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
}: {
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
        itemFollow: () => Promise.resolve({ following: false }),
        deleteWorkItem: () => Promise.resolve(),
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      }),
    },
  );
  await settle();
  return { view, asked };
};

const panelOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
  view.container.querySelector<HTMLElement>('[data-item-panel]') ?? document.body;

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
    await person().type(panel.getByRole('textbox', { name: 'Description' }), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toEqual([
      { body: 'Üç teklif', expectedUpdatedAt: SEEN_AT },
      { body: 'Üç teklif', expectedUpdatedAt: THEIRS_AT },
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
    await person().type(panel.getByRole('textbox', { name: 'Description' }), 'Üç teklif');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked).toEqual([{ body: 'Üç teklif', expectedUpdatedAt: SEEN_AT }]);
    expect(panel.getByRole<HTMLTextAreaElement>('textbox', { name: 'Description' }).value).toBe(
      'Ayşe’nin açıklaması',
    );
    expect(
      view.getByText('Ayşe Yılmaz changed the description while you were editing. Showing theirs.'),
    ).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(asked[1]).toEqual({ body: 'Üç teklif', expectedUpdatedAt: THEIRS_AT });
    await clearToasts();
  });
});

describe('the start and the estimate', () => {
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

  test('the start is a date chosen in place, and a start after the due date is said, not sent', async () => {
    const { view, asked } = await draw({
      update: (request) =>
        Promise.resolve(answerOf({ ...ROW, startsOn: request.startsOn ?? null }, THEIRS_AT)),
    });
    const panel = within(panelOf(view));
    await person().click(panel.getByRole('button', { name: 'Start: —' }));
    const late = panel.getByLabelText<HTMLInputElement>('Start');
    await person().type(late, '2026-12-24{Enter}');
    await settle();
    expect(asked).toEqual([]);
    expect(panel.getByRole('alert').textContent).toBe('The start can’t be after the due date.');
    await person().click(panel.getByRole('button', { name: 'Start: —' }));
    await person().type(panel.getByLabelText('Start'), '2026-12-01{Enter}');
    await settle();
    expect(asked).toEqual([{ startsOn: '2026-12-01', expectedUpdatedAt: SEEN_AT }]);
    expect(panel.getByRole('button', { name: 'Start: Dec 1' })).toBeDefined();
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

  test('a deleted item gives focus to the row after it', async () => {
    const NEXT = { ...ROW, id: id(16), number: 16, title: 'Elektrik projesi' };
    const { view } = await draw({
      items: [ROW, NEXT],
      onScreen: [NEXT.id],
    });
    // Deleting answers 204 and the panel closes; the row after it takes the focus.
    await person().click(within(panelOf(view)).getByRole('button', { name: 'More' }));
    await person().click(view.getByRole('menuitem', { name: 'Delete' }));
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    // Focus is given a frame after the panel closes: waited for, not guessed at.
    await waitFor(() => {
      expectFocusOn(view.getByRole('row', { name: NEXT.title }));
    });
  });
});

describe('a guest', () => {
  test('sees the item but nothing that changes it', async () => {
    const { view } = await draw({ guest: true });
    const panel = within(panelOf(view));
    expect(panel.getByText('Tadilat firması seçimi', { selector: 'p' })).toBeDefined();
    expect(panel.queryByRole('combobox', { name: 'Comment' })).toBeNull();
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
    expect(view.getByRole('menuitem', { name: 'Copy link' })).toBeDefined();
  });
});
