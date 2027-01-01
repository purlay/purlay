/**
 * The Overview's Items over a server of three projects and of none, for the tests of choosing rows there (#2386): one project in
 * use as the other tests have it, a second with statuses of its own, a third archived; and items whose every write is judged on
 * its own (`many-server.ts`).
 */
import { fireEvent } from '@testing-library/react';
import type {
  ChangeWorkItemsRequest,
  DeleteWorkItemsRequest,
  MeResponse,
  ProjectDetail,
  UpdateWorkItemRequest,
  WorkItem,
  WorkItemPage,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { ApiError } from '../../../data/errors';
import type { Locale } from '../../../i18n/types';
import { WHEN, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { Announcer } from '../../../ui/announcer';
import { snapshotItemOf } from '../project-store';
import { manyServer } from './many-server';
import {
  MEMBERS,
  PROJECT,
  PROJECT_ID,
  ROW,
  TASK,
  TODO,
  deletionOf,
  id,
  item,
  must,
  recordOf,
  settle,
} from './project-world';

const GEBZE_ID = id(710);
const OLD_ID = id(720);
export const GEBZE_DONE = id(812);
const GEBZE_TODO = id(810);

const detailOf = (
  projectId: string,
  name: string,
  key: string,
  over: Partial<ProjectDetail> = {},
): ProjectDetail => ({ ...PROJECT, id: projectId, name, key, ...over });

const GEBZE = detailOf(GEBZE_ID, 'Gebze hattı', 'GBZ', {
  statuses: [
    { ...must(PROJECT.statuses[0]), id: GEBZE_TODO, name: 'Sırada' },
    {
      ...must(PROJECT.statuses.find((status) => status.category === 'done')),
      id: GEBZE_DONE,
      name: 'Teslim edildi',
      position: 2,
    },
    {
      ...must(PROJECT.statuses.find((status) => status.category === 'done')),
      id: id(813),
      name: 'Vazgeçildi',
      position: 3,
    },
  ],
});
const OLD = detailOf(OLD_ID, 'Eski depo', 'ESK', { archivedAt: WHEN });
const PROJECTS: ReadonlyMap<string, ProjectDetail> = new Map(
  [PROJECT, GEBZE, OLD].map((detail) => [detail.id, detail]),
);

/** An item of the first project (IZM), of Gebze hattı (GBZ), of the archived one (ESK) and of none. */
export const inIzmir = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  ...recordOf(item(n, { statusId: TODO, typeId: TASK })),
  projectId: PROJECT_ID,
  title: `Madde ${String(n)}`,
  ...over,
});
export const inGebze = (n: number, over: Partial<WorkItem> = {}): WorkItem =>
  inIzmir(n, { projectId: GEBZE_ID, statusId: GEBZE_TODO, ...over });
export const inOld = (n: number, over: Partial<WorkItem> = {}): WorkItem =>
  inIzmir(n, { projectId: OLD_ID, ...over });
export const inNone = (n: number, over: Partial<WorkItem> = {}): WorkItem =>
  inIzmir(n, { projectId: null, statusId: null, typeId: null, number: null, rank: null, ...over });

interface Options {
  readonly items: readonly WorkItem[];
  readonly path?: string;
  readonly role?: 'owner' | 'member';
  readonly guest?: boolean;
  readonly locale?: Locale;
  readonly pageSize?: number;
  /** Gebze hattı is never answered. */
  readonly unread?: boolean;
  /** Refuses the change, the delete or the restore of an item, as the server would, in place of making it. */
  readonly refuse?: (itemId: string) => ApiError | null;
  /** Runs as a request of many changes arrives, before any is judged: somebody else's write of that moment. */
  readonly arrives?: (held: Map<string, WorkItem>) => void | Promise<void>;
  /** Runs as a delete of many arrives, before anything is deleted. */
  readonly deleting?: () => void | Promise<void>;
  /** Runs as a page of the list has been put together, before it is answered. */
  readonly pageMade?: () => void | Promise<void>;
}

export interface AllItemsWorld {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly main: () => HTMLElement;
  readonly here: () => string;
  /** The items as the server holds them. */
  readonly held: Map<string, WorkItem>;
  readonly changed: ChangeWorkItemsRequest[];
  readonly deleted: DeleteWorkItemsRequest[];
  /** The snapshots read whole, by project. */
  readonly snapshots: string[];
  /** How many pages of the list were asked for. */
  readonly pages: () => number;
  readonly row: (n: number) => HTMLElement;
  readonly box: (n: number) => HTMLElement;
  /** The numbers of the rows drawn, and of those chosen among them. */
  readonly rows: () => number[];
  readonly chosen: () => number[];
  readonly bar: () => HTMLElement | null;
}

const numberOf = (row: Element): number =>
  Number(/Madde (\d+)/.exec(row.textContent)?.[1] ?? Number.NaN);

export const openAllItems = async ({
  items,
  path = '',
  role = 'owner',
  guest = false,
  locale,
  pageSize = 100,
  unread = false,
  refuse = (): ApiError | null => null,
  arrives = (): void => undefined,
  pageMade = (): void => undefined,
  deleting = (): void => undefined,
}: Options): Promise<AllItemsWorld> => {
  await Promise.all([
    import('../all-items/all-items-view'),
    import('../all-items/opened-over-list'),
    import('../item-panel'),
  ]);
  const held = new Map(items.map((each) => [each.id, each]));
  const trash = new Map<string, WorkItem>();
  const changed: ChangeWorkItemsRequest[] = [];
  const deleted: DeleteWorkItemsRequest[] = [];
  const snapshots: string[] = [];
  let writes = 0;
  let pages = 0;
  const now = (): string => {
    writes += 1;
    return new Date(Date.parse(WHEN) + writes * 1_000).toISOString();
  };
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role,
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  const judged = (itemId: string): WorkItem => {
    const refusal = refuse(itemId);
    if (refusal !== null) throw refusal;
    const was = held.get(itemId);
    if (was === undefined) throw new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'No such item.');
    return was;
  };
  const update = (itemId: string, request: UpdateWorkItemRequest): Promise<WorkItem> => {
    const was = judged(itemId);
    const { status, expectedUpdatedAt, ...set } = request;
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== was.updatedAt)
      throw new ApiError(409, 'WORK_ITEM_CHANGED', 'Somebody changed it.');
    const statuses = was.projectId === null ? [] : (PROJECTS.get(was.projectId)?.statuses ?? []);
    const to = statuses.find((each) => each.id === status);
    if (status !== undefined && to === undefined)
      throw new ApiError(400, 'VALIDATION_FAILED', 'Not a status of its project.');
    const next = {
      ...was,
      ...set,
      ...(to === undefined ? {} : { statusId: to.id, state: to.category }),
      updatedAt: now(),
    } as WorkItem;
    held.set(itemId, next);
    return Promise.resolve(next);
  };
  const many = manyServer({
    rowOf: (itemId) => held.get(itemId),
    update,
    remove: (itemId) => {
      const was = judged(itemId);
      held.delete(itemId);
      trash.set(deletionOf(itemId), was);
      return Promise.resolve({ deletionId: deletionOf(itemId), subItems: 0 });
    },
    restore: (deletionId) => {
      const back = must(trash.get(deletionId));
      held.set(back.id, back);
      trash.delete(deletionId);
      return Promise.resolve({ item: back, restored: 1, movedToTop: false, linksDropped: 0 });
    },
    keep: () => {
      const was = new Map(held);
      return (): void => {
        held.clear();
        for (const [itemId, each] of was) held.set(itemId, each);
      };
    },
    onRequest: () => undefined,
  });
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    {
      path: `/w/acme/projects?view=items${path}`,
      ...(locale === undefined ? {} : { locale }),
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        members: () => Promise.resolve([...MEMBERS]),
        projectOverview: () =>
          Promise.resolve({
            rows: [ROW, { ...ROW, projectId: GEBZE_ID, name: GEBZE.name }],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        project: (_workspace, projectId) =>
          unread && projectId === GEBZE_ID
            ? new Promise(() => undefined)
            : Promise.resolve(must(PROJECTS.get(projectId))),
        projectSnapshot: (_workspace, projectId) => {
          snapshots.push(projectId);
          return Promise.resolve({
            projectId,
            items: [...held.values()].flatMap((each) =>
              each.projectId === projectId ? (snapshotItemOf(each) ?? []) : [],
            ),
            links: [],
            linkedItems: [],
          });
        },
        projectViews: () => Promise.resolve({ views: [], defaults: { project: null, mine: null } }),
        workspaceViews: () => Promise.resolve({ views: [] }),
        allItems: async (_workspace, { filter, after }): Promise<WorkItemPage> => {
          pages += 1;
          const asked = JSON.parse(filter ?? '{}') as {
            hideFinished?: boolean;
            priorities?: string[];
          };
          const listed = [...held.values()]
            .filter((each) => asked.hideFinished !== true || each.state === 'open')
            .filter((each) => asked.priorities?.includes(each.priority) ?? true)
            .toSorted((one, two) => (one.id < two.id ? -1 : 1));
          const from = after === undefined ? 0 : listed.findIndex((each) => each.id === after) + 1;
          const data = listed.slice(from, from + pageSize);
          const page = {
            data,
            nextCursor: from + pageSize < listed.length ? (data.at(-1)?.id ?? null) : null,
            blocked: {},
          };
          await pageMade();
          return page;
        },
        workItem: (_workspace, itemId) => Promise.resolve(judged(itemId)),
        changeWorkItems: async (workspaceId, input) => {
          changed.push(input);
          await arrives(held);
          return await many.changeWorkItems(workspaceId, input);
        },
        deleteWorkItems: async (workspaceId, input) => {
          deleted.push(input);
          await deleting();
          return await many.deleteWorkItems(workspaceId, input);
        },
        restoreWorkItems: many.restoreWorkItems,
        itemReminders: (_workspace, itemId) => Promise.resolve({ itemId, reminders: [] }),
        itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
        itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
        itemFollow: () => Promise.resolve({ following: false }),
        ideaOfWorkItem: () => Promise.resolve(null),
      }),
    },
  );
  await settle();
  await settle();
  const main = (): HTMLElement => view.getByRole('main');
  const row = (n: number): HTMLElement =>
    must(main().querySelector<HTMLElement>(`[data-item="${id(n)}"]`));
  const numbers = (selector: string): number[] =>
    [...main().querySelectorAll(selector)].map(numberOf);
  return {
    view,
    main,
    here: () => view.world.history.stack.at(-1) ?? '',
    held,
    changed,
    deleted,
    snapshots,
    pages: () => pages,
    row,
    box: (n) => must(row(n).querySelector<HTMLElement>('[role="checkbox"]')),
    rows: () => numbers('[data-item-row]'),
    chosen: () => numbers('[data-item-row][aria-selected="true"]'),
    bar: () => main().querySelector<HTMLElement>('[data-selection-bar]'),
  };
};

/** Runs `body` at a phone's width. */
export const onPhone = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query.includes('max-width') || query.startsWith('(width <'),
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

/** Chooses the rows by their boxes. */
export const choose = async (at: AllItemsWorld, ...numbers: readonly number[]): Promise<void> => {
  for (const n of numbers) fireEvent.click(at.box(n));
  await settle();
};
