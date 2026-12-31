/**
 * A project's screen through the real frame over an API the test writes: the project of the screen's tests (Yeni şube açılışı —
 * İzmir, two stages and four items), its people, and `open`, which draws it at an address and keeps what the screen sent. Shared
 * by every test of a project's screen, so one world is written once.
 */
import { afterAll, beforeAll } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { Profiler, type ProfilerOnRenderCallback } from 'react';
import type {
  BlockedByOpenItemDetails,
  ChangedWorkItem,
  LinkedItem,
  WorkItemLink,
  CreateWorkItemRequest,
  CreateWorkItemsRequest,
  CreatedWorkItems,
  DeletedWorkItem,
  MeResponse,
  ProjectDetail,
  ProjectOverview,
  RestoredWorkItem,
  SnapshotItem,
  TrashedItem,
  UpdateProjectRequest,
  UpdateWorkItemRequest,
  WorkItem,
  WorkspaceMember,
} from '@purlay/types';
import { compareBy, rankAfter, rankBetween, TRASH_KEPT_DAYS } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { systemClock } from '../../../system-clock';
import { branchOf } from '../project-work';
import { ApiError } from '../../../data/errors';
import type { Locale } from '../../../i18n/types';
import { IDS, NO_PROFILE, WHEN, aSession, aSignedInApi, aUser } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { manyServer } from './many-server';
import { askedOf } from './asked-item';

/**
 * The List and the Board draw their rows in windows: jsdom lays nothing out, so every viewport is given a tall height while the
 * file's tests run. The prototype is held, not looked up again at the end: the DOM's globals may be gone by then.
 */
export const tallViewports = (): void => {
  let height: PropertyDescriptor | undefined;
  let element: object | undefined;
  beforeAll(() => {
    element = Element.prototype;
    height = Object.getOwnPropertyDescriptor(element, 'clientHeight');
    Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => 2000 });
  });
  afterAll(() => {
    if (element !== undefined && height !== undefined)
      Object.defineProperty(element, 'clientHeight', height);
  });
};

export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

/** What a test needs to be there: thrown when it is not, so a missing element fails the test where it is looked for. */
export const must = <T,>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
};

/** Leaves the screen: its toasts taken away while they are drawn (the store outlives the screen), then the screen. */
export const leave = async (world: {
  readonly view: { readonly unmount: () => void };
}): Promise<void> => {
  await clearToasts();
  world.view.unmount();
};

/** The Projects toasts live in one store for the whole run: each said here is taken away, so the next test starts with none. */
/**
 * A toast's line of what was left out, matched whole: its item keys are elements of their own, so that none breaks at its
 * hyphen, and text is otherwise matched element by element.
 */
export const wholeLine =
  (line: string | RegExp) =>
  (_: string, element: Element | null): boolean => {
    if (element?.hasAttribute('data-toast-detail') !== true) return false;
    const said = element.textContent;
    return typeof line === 'string' ? said === line : line.test(said);
  };

export const clearToasts = async (): Promise<void> => {
  for (const toast of document.querySelectorAll('[aria-live="polite"] > div'))
    fireEvent.keyDown(toast, { key: 'Escape' });
  await settle();
};

/** A block's refusal (`403 BLOCKING_LEAD_REQUIRED`, D-378): which change it refused, and whether only an owner or an admin may. */
export const blockingLeadRefusal = (
  act: 'reopen' | 'move' | 'delete',
  leadless = false,
): ApiError =>
  new ApiError(
    403,
    'BLOCKING_LEAD_REQUIRED',
    'no',
    {},
    undefined,
    [],
    null,
    null,
    null,
    null,
    null,
    null,
    { act, leadless },
  );

export const id = (n: number): string =>
  `0199155c-${(0xa000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
export const STAGE = id(901);
export const TASK = id(902);
export const TODO = id(800);
export const DOING = id(801);
export const DONE = id(802);
export const PROJECT_ID = id(700);
const AYSE = { ...aUser('ayse', IDS.alice), displayName: 'Ayşe Yılmaz' };

export const PROJECT: ProjectDetail = {
  id: PROJECT_ID,
  name: 'Yeni şube açılışı — İzmir',
  key: 'IZM',
  description: '',
  leadId: IDS.alice,
  startsOn: '2026-11-01',
  dueOn: '2026-12-26',
  archivedAt: null,
  templateName: 'Staged delivery',
  createdBy: IDS.me,
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
  types: [
    { id: STAGE, name: 'Stage', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Task', position: 1, glyph: 'task', contains: false },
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

/** Another project of the workspace, holding nothing: where a test that leaves the project goes. */
export const OTHER_PROJECT_ID = id(710);
const OTHER_PROJECT: ProjectDetail = {
  ...PROJECT,
  id: OTHER_PROJECT_ID,
  name: 'Depo taşınması',
  key: 'DEP',
  itemCounts: { total: 0, open: 0, done: 0, finishedAt: null },
};

export const item = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id: id(n),
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: TASK,
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: TODO,
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: WHEN,
  updatedBy: null,
  createdBy: IDS.me,
  ...over,
});

// Plan › Kira sözleşmesi (done), Tadilat firması seçimi › Açılış daveti; Hazırlık › Raf montajı (late).
/** A finish refused over open blockers (`409 BLOCKED_BY_OPEN_ITEM`, D-378): which, how many, and whether the caller may override. */
export const blockedRefusal = (
  blockers: BlockedByOpenItemDetails['blockers'],
  count: number,
  mayOverride: boolean,
): ApiError =>
  new ApiError(
    409,
    'BLOCKED_BY_OPEN_ITEM',
    'waits',
    {},
    undefined,
    [],
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    { blockers, count, mayOverride },
  );

/** A link that `source` blocks `target`, numbered as items are. */
export const blocksLink = (n: number, source: string, target: string): WorkItemLink => ({
  id: id(600 + n),
  kind: 'blocks',
  sourceId: source,
  targetId: target,
});

export const ITEMS: readonly SnapshotItem[] = [
  item(1, { typeId: STAGE, title: 'Plan', dueOn: '2026-12-10' }),
  item(2, { typeId: STAGE, title: 'Hazırlık', dueOn: '2026-11-20' }),
  item(3, {
    parentId: id(1),
    depth: 2,
    title: 'Kira sözleşmesi',
    state: 'done',
    statusId: DONE,
    assigneeId: IDS.alice,
    priority: 'high',
  }),
  item(4, {
    parentId: id(1),
    depth: 2,
    title: 'Tadilat firması seçimi',
    statusId: DOING,
    assigneeId: IDS.me,
    dueOn: '2026-11-25',
    commentCount: 2,
  }),
  item(5, { parentId: id(4), depth: 3, title: 'Açılış daveti' }),
  item(6, { parentId: id(2), depth: 2, title: 'Raf montajı', dueOn: '2026-11-20' }),
];

export const MEMBERS: readonly WorkspaceMember[] = [
  { user: AYSE, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
  {
    user: { ...aUser('dogancan', IDS.me), displayName: 'Dogancan' },
    role: 'owner',
    joinedAt: WHEN,
    profile: NO_PROFILE,
  },
];

/** The project's row of the overview, as the head and the sidebar read it. */
export const ROW: ProjectOverview['rows'][number] = {
  projectId: PROJECT_ID,
  name: PROJECT.name,
  leadId: IDS.alice,
  health: 'late',
  reason: { code: 'stage_overdue', stage: 'Hazırlık', date: '2026-11-20', open: 1 },
  stage: 'Hazırlık',
  stageDueOn: '2026-11-20',
  dueOn: '2026-12-26',
  date: '2026-11-20',
  daysOver: 10,
  openItems: 3,
  overdueItems: 1,
  totalItems: 4,
  doneItems: 1,
  containerItems: 2,
  finishedAt: null,
};

/** The id the world gives the deletion of an item. */
export const deletionOf = (itemId: string): string => `de1e7ed0${itemId.slice(8)}`;

const DAY_MS = 86_400_000;

/** Where the trash says an item is: deleted just now, on its own, by somebody who may bring it back, unless `over` says otherwise. */
export const inTrash = (itemId: string, over: Partial<TrashedItem['entry']> = {}): TrashedItem => ({
  projectId: PROJECT_ID,
  entry: {
    deletionId: deletionOf(itemId),
    itemId,
    number: 77,
    typeId: null,
    title: 'Şömine onarımı',
    subItems: 0,
    deletedAt: systemClock.now().toISOString(),
    deletedBy: null,
    purgeAt: new Date(systemClock.now().getTime() + TRASH_KEPT_DAYS * DAY_MS).toISOString(),
    mayRestore: true,
    mayPurge: false,
    ...over,
  },
});

const notInTrash = (): ApiError => new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Not in the trash.');

export interface World {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly main: () => HTMLElement;
  readonly here: () => string;
  readonly created: CreateWorkItemRequest[];
  readonly updated: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
  readonly projectChanges: UpdateProjectRequest[];
  readonly deleted: string[];
  /** The requests for many items at once, by how many each asked for; each item is in `updated` or `deleted` too. */
  readonly manyRequests: readonly number[];
  /** The server's items as they are now: what another screen's fake answers from. */
  readonly items: () => readonly SnapshotItem[];
  /**
   * Someone else's change: the server's items become `change`'s, and the screen reads them again as it does when the window takes
   * the focus back.
   */
  readonly elsewhere: (
    change: (items: readonly SnapshotItem[]) => readonly SnapshotItem[],
  ) => Promise<void>;
}

export const recordOf = (row: SnapshotItem): WorkItem => ({
  ...row,
  body: '',
  bodyFormat: 'plain',
  createdBy: IDS.me,
  createdAt: WHEN,
  projectId: PROJECT_ID,
});

/** Every change has a time of its own, as the server's do. */
const CHANGES_BEGIN = Date.parse('2026-12-01T09:00:00.000Z');

/** The key the server gives an item placed right after `after` (`null`: first) among its siblings, as `rank.ts` makes it. */
const rankAfterSibling = (
  items: readonly SnapshotItem[],
  moved: SnapshotItem,
  after: string | null,
): string => {
  const siblings = items
    .filter((each) => each.parentId === moved.parentId && each.id !== moved.id)
    .toSorted(compareBy([], { compareTitles: () => 0 }));
  const at = after === null ? -1 : siblings.findIndex((each) => each.id === after);
  return rankBetween(siblings[at]?.rank ?? null, siblings[at + 1]?.rank ?? null);
};

/** The key the server gives an item moved under another parent with no place named: after every sibling there (`rankLast`). */
const rankLastUnder = (items: readonly SnapshotItem[], parentId: string | null): string =>
  rankAfter(
    items
      .filter((each) => each.parentId === parentId)
      .toSorted(compareBy([], { compareTitles: () => 0 }))
      .at(-1)?.rank ?? null,
  );

export const open = async ({
  path = '',
  project = PROJECT,
  items = ITEMS,
  guest = false,
  role = 'owner',
  over = {},
  deleteAnswers,
  batchAnswers = async (_input, make): Promise<CreatedWorkItems> => await make(),
  refuse = (): boolean => false,
  arrives,
  links = [],
  linkedItems = [],
  onCommit,
  locale,
  zone,
}: {
  readonly path?: string;
  readonly project?: ProjectDetail;
  readonly items?: readonly SnapshotItem[];
  readonly guest?: boolean;
  readonly role?: 'owner' | 'member';
  readonly over?: Partial<Api>;
  /** What a delete is answered with once the item has gone: later, or not at all, or as somebody else's delete before it. */
  readonly deleteAnswers?: () => Promise<DeletedWorkItem | null>;
  /** How a request that makes several items is answered: `make` makes them, or finds those it made before by their ids. */
  readonly batchAnswers?: (
    input: CreateWorkItemsRequest,
    make: () => Promise<CreatedWorkItems>,
  ) => Promise<CreatedWorkItems>;
  /** A change the server refuses, after it is recorded in `updated`: with its own failure, or a validation one when `true`. */
  readonly refuse?: (itemId: string, request: UpdateWorkItemRequest) => boolean | ApiError;
  /** How long a change is on its way: the server takes changes in the order they arrive, not the order they were sent in. */
  readonly arrives?: (itemId: string) => Promise<void>;
  /** The snapshot's links and the items of other projects at their far ends (plan G2.4). */
  readonly links?: readonly WorkItemLink[];
  readonly linkedItems?: readonly LinkedItem[];
  /** Hears every commit of the screen (a React `Profiler`): what a test that counts drawing reads (D-440). */
  readonly onCommit?: ProfilerOnRenderCallback;
  readonly locale?: Locale;
  /** The workspace's zone, whose days its projects are read in; the viewer's own is the machine's. */
  readonly zone?: string;
} = {}): Promise<World> => {
  await clearToasts();
  // The module's screens, the views and the sidebar (its rows and its head's New item, the manifest's `sidebar` chunk) are
  // chunks of their own: read before the screen draws, so a cold run (CI's, every file a fresh transpile) does not find the
  // screen or the List still a skeleton, the sidebar without New item, or an item's address without its panel, after the turns
  // `settle` waits (#1707, #1799). What a test asserts is the screen, not the chunk's load.
  await Promise.all([
    import('../no-project-screen'),
    import('../project-screen'),
    import('../item-panel'),
    import('../projects-sidebar'),
    import('../views/tree-view'),
    import('../views/board-view'),
  ]);
  const created: CreateWorkItemRequest[] = [];
  const updated: World['updated'] = [];
  let changes = 0;
  const projectChanges: UpdateProjectRequest[] = [];
  const deleted: string[] = [];
  const trashed = new Map<string, readonly SnapshotItem[]>();
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: guest ? 'member' : role,
      ...(zone === undefined ? {} : { effectiveTimeZone: zone }),
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  let snapshot = items;
  const manyRequests: number[] = [];
  const one = {
    updateWorkItem: async (
      _workspace: string,
      itemId: string,
      request: UpdateWorkItemRequest,
    ): Promise<ChangedWorkItem> => {
      updated.push({ itemId, request });
      if (arrives !== undefined) await arrives(itemId);
      const refused = refuse(itemId, request);
      if (refused instanceof ApiError) throw refused;
      if (refused) throw new ApiError(400, 'VALIDATION_FAILED', 'Refused.');
      const was = snapshot.find((each) => each.id === itemId) ?? item(99);
      // As the server does (`rank.ts`): a place after an item that is not under the parent it lands in is refused.
      const lands = request.parentId === undefined ? was.parentId : request.parentId;
      if (
        request.after !== undefined &&
        request.after !== null &&
        snapshot.find((each) => each.id === request.after)?.parentId !== lands
      )
        throw new ApiError(400, 'VALIDATION_FAILED', 'Refused.', {
          after: 'Choose an item under the same parent.',
        });
      const status = project.statuses.find((each) => each.id === request.status);
      const changedAt = new Date(CHANGES_BEGIN + changes * 1000).toISOString();
      changes += 1;
      const now: SnapshotItem = {
        ...was,
        ...(status === undefined ? {} : { statusId: status.id, state: status.category }),
        ...(request.assigneeId === undefined ? {} : { assigneeId: request.assigneeId }),
        ...(request.priority === undefined ? {} : { priority: request.priority }),
        ...(request.parentId === undefined ? {} : { parentId: request.parentId }),
        ...(request.title === undefined ? {} : { title: request.title }),
        ...(request.dueOn === undefined ? {} : { dueOn: request.dueOn }),
        ...(request.estimateMinutes === undefined
          ? {}
          : { estimateMinutes: request.estimateMinutes }),
        ...(request.after === undefined
          ? lands === was.parentId
            ? {}
            : { rank: rankLastUnder(snapshot, lands) }
          : {
              // Among the siblings where it lands: a move with a place names its new parent too.
              rank: rankAfterSibling(
                snapshot,
                request.parentId === undefined ? was : { ...was, parentId: request.parentId },
                request.after,
              ),
            }),
        // A reorder alone is no change of the item's content: its time stays, as the server keeps it (design §6.28).
        updatedAt:
          request.after !== undefined && Object.keys(request).length === 1
            ? was.updatedAt
            : changedAt,
      };
      snapshot = snapshot.map((each) => (each.id === itemId ? now : each));
      return { ...recordOf(now), previousUpdatedBy: null };
    },
    deleteWorkItem: (_workspace: string, itemId: string): Promise<DeletedWorkItem | null> => {
      deleted.push(itemId);
      const branch = branchOf(snapshot, itemId);
      const deletionId = deletionOf(itemId);
      trashed.set(
        deletionId,
        snapshot.filter((each) => branch.has(each.id)),
      );
      snapshot = snapshot.filter((each) => !branch.has(each.id));
      return deleteAnswers === undefined
        ? Promise.resolve({ deletionId, subItems: branch.size - 1 })
        : deleteAnswers();
    },
    restoreFromTrash: (_workspace: string, deletionId: string): Promise<RestoredWorkItem> => {
      const back = trashed.get(deletionId);
      const top = back?.find((each) => deletionOf(each.id) === deletionId);
      if (back === undefined || top === undefined) return Promise.reject(notInTrash());
      trashed.delete(deletionId);
      snapshot = [...snapshot, ...back].toSorted((a, b) => a.number - b.number);
      return Promise.resolve({
        item: recordOf(top),
        restored: back.length,
        movedToTop: false,
        linksDropped: 0,
      });
    },
  };
  // What a test says of one item's route holds for one of many.
  const { updateWorkItem, deleteWorkItem, restoreFromTrash } = { ...one, ...over };
  const many = manyServer({
    rowOf: (itemId) => snapshot.find((each) => each.id === itemId),
    update: (itemId, request) => updateWorkItem(IDS.workspace, itemId, request),
    remove: async (itemId) => must(await deleteWorkItem(IDS.workspace, itemId)),
    restore: (deletionId) => restoreFromTrash(IDS.workspace, deletionId),
    keep: () => {
      const was = snapshot;
      return (): void => {
        snapshot = was;
      };
    },
    onRequest: (count) => manyRequests.push(count),
  });
  const view = await renderApp(
    onCommit === undefined ? (
      <Outlet />
    ) : (
      <Profiler id="screen" onRender={onCommit}>
        <Outlet />
      </Profiler>
    ),
    {
      path: `/w/acme/projects/p/${PROJECT_ID}${path}`,
      ...(locale === undefined ? {} : { locale }),
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        members: () => Promise.resolve([...MEMBERS]),
        itemReminders: (_workspace, itemId) => Promise.resolve({ itemId, reminders: [] }),
        project: (_workspace, projectId) =>
          Promise.resolve(projectId === OTHER_PROJECT_ID ? OTHER_PROJECT : project),
        projectSnapshot: (_workspace, projectId) =>
          Promise.resolve(
            projectId === OTHER_PROJECT_ID
              ? { projectId, items: [], links: [], linkedItems: [] }
              : {
                  projectId: PROJECT_ID,
                  items: [...snapshot],
                  links: [...links],
                  linkedItems: [...linkedItems],
                },
          ),
        // No saved view and no default unless a test says: the project opens on List.
        projectViews: () => Promise.resolve({ views: [], defaults: { project: null, mine: null } }),
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...ROW, name: project.name }],
            noProjectCount: 0,
            myOpenCount: 1,
          }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        createWorkItem: (_workspace, input) => {
          created.push(askedOf(input));
          const made = item(40 + created.length, {
            title: input.title,
            typeId: input.typeId ?? TASK,
            parentId: input.parentId ?? null,
            depth: input.parentId === undefined ? 1 : 2,
            ...(input.assigneeId === undefined ? {} : { assigneeId: input.assigneeId }),
            ...(input.priority === undefined ? {} : { priority: input.priority }),
          });
          snapshot = [...snapshot, made];
          return Promise.resolve({ ...recordOf(made), projectId: input.projectId ?? null });
        },
        createWorkItems: async (_workspace, input) => {
          const [first] = input.items;
          const parent = snapshot.find((each) => each.id === first?.parentId);
          return await batchAnswers(input, () => {
            const had = new Set(snapshot.map((each) => each.id));
            const rows = input.items
              .filter((each) => !had.has(each.id))
              .map((each, at) => {
                created.push(askedOf(each));
                return item(41 + snapshot.length + at, {
                  id: each.id,
                  title: each.title,
                  parentId: each.parentId ?? null,
                  depth: parent === undefined ? 1 : parent.depth + 1,
                });
              });
            snapshot = [...snapshot, ...rows];
            const asked = new Set(input.items.map((each) => each.id));
            return Promise.resolve({
              items: snapshot.filter((each) => asked.has(each.id)).map(recordOf),
            });
          });
        },
        ...one,
        ...many,
        trashedItem: () => Promise.reject(notInTrash()),
        updateProject: (_workspace, _project, request) => {
          projectChanges.push(request);
          return Promise.resolve(project);
        },
        deleteProject: () => Promise.resolve(),
        workItem: (_workspace, itemId) =>
          Promise.resolve(recordOf(snapshot.find((each) => each.id === itemId) ?? item(99))),
        itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
        itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        itemFollow: () => Promise.resolve({ following: false }),
        // No item came from an idea, unless a test says.
        ideaOfWorkItem: () => Promise.resolve(null),
        ...over,
      }),
    },
  );
  await settle();
  const main = (): HTMLElement => view.getByRole('main');
  return {
    view,
    main,
    here: () => view.world.history.stack.at(-1) ?? '',
    created,
    updated,
    projectChanges,
    deleted,
    manyRequests,
    items: () => snapshot,
    elsewhere: async (change): Promise<void> => {
      snapshot = change(snapshot);
      window.dispatchEvent(new Event('focus'));
      await settle();
    },
  };
};

/** The project's read, which answers a colleague's change from `change` on; the page is not told of it. */
export const snapshotChangedUnseen = (): {
  readonly projectSnapshot: Api['projectSnapshot'];
  readonly change: (items: readonly SnapshotItem[]) => void;
} => {
  let now: readonly SnapshotItem[] = ITEMS;
  return {
    projectSnapshot: () =>
      Promise.resolve({ projectId: PROJECT_ID, items: [...now], links: [], linkedItems: [] }),
    change: (items): void => {
      now = items;
    },
  };
};

/** The List's row of an item, by its title. */
export const rowOf = (world: World, title: string): HTMLElement => {
  const found = [...world.main().querySelectorAll<HTMLElement>('[data-item-row]')].find((row) =>
    row.textContent.includes(title),
  );
  if (found === undefined) throw new Error(`no row ${title}`);
  return found;
};

export const stageOf = (world: World, title: string): HTMLElement => {
  const found = [...world.main().querySelectorAll<HTMLElement>('[data-stage-row]')].find((row) =>
    row.textContent.includes(title),
  );
  if (found === undefined) throw new Error(`no stage ${title}`);
  return found;
};
