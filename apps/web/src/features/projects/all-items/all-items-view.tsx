/**
 * The Overview's "Items" (#2386, the approved picture): the items of every project and of none in one list, read a page at a
 * time (D-550), with its filter chips, the workspace's saved views (D-547) and the item panel over it. Filter, order, view and
 * open item are in the address. The head's line, which says how many only once every page is read, is drawn into the
 * Overview's head.
 *
 * A chunk of its own, asked for by `view=items`.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { OverviewRow, User, WorkItem, WorkspaceView } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { failureInPlace } from '../../../data/held-read';
import { keys } from '../../../data/keys';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { useRoute } from '../../../router/router-provider';
import { useWorkspace } from '../../shell/workspace';
import { useProjectHealth } from '../my-work/done-lately';
import { useMyWorkProjects, type MyWorkProjects } from '../my-work/my-work-data';
import { PanelWaiting } from '../parts/panel-waiting';
import { WorkButton } from '../parts/work-button';
import { useWorkToast } from '../parts/work-toast';
import { SkeletonRows, WorkError, WorkState } from '../parts/work-states';
import { knownPeople, useProjectsApi } from '../projects-api';
import { useGo } from '../screen-address';
import { useToday } from '../today';
import { ITEM_PARAM, useAsked, type OpenedItem } from '../use-opened-item';
import type { PanelAsk } from '../views/project-views';
import type { FilterChoices } from '../views/filter-choices';
import { filterClauses } from '@purlay/types';
import { FilterBar } from './filter-bar';
import { ItemTable } from './item-table';
import type { ListBehind } from './opened-over-list';
import { useAllItems, type AllItems } from './use-all-items';
import { useViewWrites, useWorkspaceViews } from './use-item-views';
import {
  ITEM_VIEW_PARAM,
  OPEN_VIEW,
  STATE_PARAMS,
  changesTo,
  isModified,
  stateIn,
  stateOfDefinition,
  type ListState,
} from './view-model';
import { ViewsMenu } from './views-menu';

const OpenedOverList = lazy(() => import('./opened-over-list'));

/** The view the address names, the list it shows, and the ways to change either. */
const useShownList = (): {
  readonly views: readonly WorkspaceView[];
  readonly current: WorkspaceView | null;
  readonly base: ListState;
  readonly state: ListState;
  readonly set: (next: ListState) => void;
  readonly show: (viewId: string | null) => void;
  /** Leaves the view to say what the address said over it, once it holds that itself. */
  readonly settle: () => void;
  /** The view asked for is not read yet: nothing is asked of the server until it is. */
  readonly waiting: boolean;
} => {
  const { search } = useRoute();
  const go = useGo();
  const { show: toast } = useWorkToast();
  const { t } = useI18n();
  const read = useWorkspaceViews();
  const views = useMemo(() => read.data ?? [], [read.data]);
  const asked = new URLSearchParams(search).get(ITEM_VIEW_PARAM);
  const current = views.find((view) => view.id === asked) ?? null;
  const gone = asked !== null && read.data !== undefined && !read.isFetching && current === null;
  const base = useMemo(
    () => (current === null ? OPEN_VIEW : stateOfDefinition(current.definition)),
    [current],
  );
  const state = stateIn(search, base);
  // Called after a write: by then the person may have opened an item, which a step made from the old address would close.
  const latestGo = useRef(go);
  latestGo.current = go;
  const clear = useMemo(() => Object.fromEntries(STATE_PARAMS.map((name) => [name, null])), []);
  // A view named by a link or taken away since: said once, and the address put right.
  useEffect(() => {
    if (!gone) return;
    toast({ tone: 'error', message: t('projects.allItems.view.gone') });
    go({ [ITEM_VIEW_PARAM]: null }, true);
  }, [gone, go, toast, t]);
  // Said once: the built-in view is listed either way, and the views are read again as the window comes back.
  const unread = read.isError && read.data === undefined;
  useEffect(() => {
    if (unread) toast({ tone: 'error', message: t('projects.allItems.view.unread') });
  }, [t, toast, unread]);
  return {
    views,
    current,
    base,
    state,
    set: (next): void => {
      go(changesTo(base, next), true);
    },
    show: (viewId): void => {
      go({ ...clear, [ITEM_VIEW_PARAM]: viewId });
    },
    settle: (): void => {
      latestGo.current(clear, true);
    },
    waiting: asked !== null && read.isPending,
  };
};

/**
 * The item the address names, opened and closed. Its project is the listed row's, else read by itself: a link or a reload
 * names an item no page holds yet.
 */
const useOpenedOverList = (
  items: readonly WorkItem[] | undefined,
  focusRow: (itemId: string) => void,
): {
  readonly opened: OpenedItem;
  readonly projectId: string | null | undefined;
  /** These items are deleted: a panel open on one of them closes, in place of its address, so Back does not go to it (#2475). */
  readonly leave: (itemIds: readonly string[]) => void;
} => {
  const { search } = useRoute();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const go = useGo();
  const id = new URLSearchParams(search).get(ITEM_PARAM);
  const [arrivedWith, setArrivedWith] = useState(id);
  if (arrivedWith !== null && id !== arrivedWith) setArrivedWith(null);
  const latestGo = useRef(go);
  latestGo.current = go;
  const listed = items?.find((item) => item.id === id);
  const { ask, askFor, forget } = useAsked(id);
  const read = useQuery({
    queryKey: keys.workItem(workspace.id, id ?? ''),
    queryFn: ({ signal }) => api.workItem(workspace.id, id ?? '', signal),
    enabled: id !== null && listed === undefined,
  });
  const open = useCallback(
    (itemId: string, what?: PanelAsk): void => {
      askFor(itemId, what);
      // The view is named with the item: an item's address on the Overview that names no list goes to the item's own place.
      latestGo.current({ view: 'items', [ITEM_PARAM]: itemId });
    },
    [askFor],
  );
  const close = useCallback((): void => {
    forget();
    latestGo.current({ [ITEM_PARAM]: null });
    if (id !== null) focusRow(id);
  }, [focusRow, forget, id]);
  // An item an address names that is gone, or out of reach: said, and no longer named.
  const { show } = useWorkToast();
  const { t } = useI18n();
  // A read that fails over an item already held leaves the panel: it is read again (D-282).
  const unopened = id !== null && listed === undefined && failureInPlace(read);
  useEffect(() => {
    if (!unopened) return;
    show({ tone: 'error', message: t('projects.allItems.itemUnread') });
    latestGo.current({ [ITEM_PARAM]: null }, true);
  }, [show, t, unopened]);
  const found = listed ?? read.data;
  const openNow = useRef(id);
  openNow.current = id;
  const leave = useCallback((itemIds: readonly string[]): void => {
    if (openNow.current !== null && itemIds.includes(openNow.current))
      latestGo.current({ [ITEM_PARAM]: null }, true);
  }, []);
  return {
    leave,
    opened: { id, arrived: id !== null && id === arrivedWith, ask, open, close },
    projectId: found?.projectId,
  };
};

const useRowFocus = (): {
  readonly box: React.RefObject<HTMLDivElement | null>;
  readonly behind: ListBehind;
  readonly setOrder: (items: readonly WorkItem[]) => void;
} => {
  const box = useRef<HTMLDivElement>(null);
  const order = useRef<readonly WorkItem[]>([]);
  const [behind] = useState((): ListBehind => ({
    focusItem: (itemId): void => {
      box.current?.querySelector<HTMLElement>(`[data-item="${itemId}"]`)?.focus();
    },
    stepItem: (itemId, by): string | null => {
      const at = order.current.findIndex((item) => item.id === itemId);
      return at === -1 ? null : (order.current[at + by]?.id ?? null);
    },
  }));
  return {
    box,
    behind,
    setOrder: (items): void => {
      order.current = items;
    },
  };
};

const usePeople = (projects: MyWorkProjects): readonly User[] => {
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data;
  return useMemo(() => {
    const told = [...projects.byId.values()].flatMap(({ detail }) => detail.people ?? []);
    const all = new Map(
      (knownPeople(members ?? [], told) ?? []).map((person) => [person.id, person]),
    );
    return [...all.values()];
  }, [members, projects.byId]);
};

/** The head's one sentence: with the number only when every page is read, so it is the number of what is listed. */
const Lede = ({
  state,
  read,
  activeProjects,
  onlyOpenOfProjects,
}: {
  readonly state: ListState;
  readonly read: AllItems;
  readonly activeProjects: number;
  /** The list is the open items with nothing else asked: the sentence says so. */
  readonly onlyOpenOfProjects: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const newest = state.sort === 'created';
  const count = read.whole ? (read.items?.length ?? 0) : null;
  let words: string;
  // An item of no project is in the number: it is then not said to be the projects'.
  const loose = count !== null && read.items?.some((item) => item.projectId === null) === true;
  if (onlyOpenOfProjects && activeProjects > 0 && !loose) {
    words =
      count === null
        ? t(newest ? 'projects.allItems.ledeNewest' : 'projects.allItems.lede', {
            count: activeProjects,
          })
        : t(newest ? 'projects.allItems.ledeCountedNewest' : 'projects.allItems.ledeCounted', {
            projects: t('projects.allItems.inProjects', { count: activeProjects }),
            count,
          });
  } else if (count !== null) {
    words = t(newest ? 'projects.allItems.ledeAllNewest' : 'projects.allItems.ledeAll', {
      count,
    });
  } else {
    words = t(newest ? 'projects.allItems.ledePlainNewest' : 'projects.allItems.ledePlain');
  }
  return <span>{words}</span>;
};

const Body = ({
  read,
  state,
  onClear,
  table,
}: {
  readonly read: AllItems;
  readonly state: ListState;
  readonly onClear: () => void;
  readonly table: React.ReactNode;
}): React.ReactNode => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  if (read.items === undefined) {
    return read.isError ? (
      <WorkError
        className="mt-6"
        title={t('projects.allItems.error')}
        body={describe(read.error)}
        failure={read.error}
        retryLabel={t('common.retry')}
        onRetry={read.retry}
      />
    ) : (
      <SkeletonRows label={t('projects.allItems.loading')} className="mt-6" />
    );
  }
  if (read.items.length > 0 || !read.whole) return table;
  const narrowed =
    state.only !== null || filterClauses({ ...state.filter, hideFinished: false }) > 0;
  return narrowed ? (
    <WorkState
      className="mt-6"
      glyph="filter"
      title={t('projects.allItems.noMatch.title')}
      body={t('projects.allItems.noMatch.body')}
      actions={<WorkButton onClick={onClear}>{t('projects.allItems.noMatch.clear')}</WorkButton>}
    />
  ) : (
    <WorkState
      className="mt-6"
      glyph="task"
      title={t(
        state.filter.hideFinished === true
          ? 'projects.allItems.empty.title'
          : 'projects.allItems.empty.titleAll',
      )}
      body={t('projects.allItems.empty.body')}
    />
  );
};

const AllItemsView = ({
  rows,
  headLine,
}: {
  /** The Overview's projects in use: their names, and how many there are. */
  readonly rows: readonly OverviewRow[];
  /** Where the head's sentence is drawn. */
  readonly headLine: HTMLElement | null;
}): React.JSX.Element => {
  const today = useToday();
  const { views, current, base, state, set, show, settle, waiting } = useShownList();
  const writes = useViewWrites();
  const { box, behind, setOrder } = useRowFocus();
  const read = useAllItems(state, !waiting);
  const items = read.items ?? [];
  setOrder(items);
  const projects = useMyWorkProjects(items);
  const health = useProjectHealth();
  const people = usePeople(projects);
  const personOf = useMemo(() => {
    const byId = new Map(people.map((person) => [person.id, person]));
    return (userId: string): User | undefined => byId.get(userId);
  }, [people]);
  const choices: FilterChoices = {
    statuses: [],
    types: [],
    labels: [],
    fields: [],
    orphans: false,
    people,
    projects: rows.map((row) => ({ id: row.projectId, name: row.name })),
    facts: ['projects', 'assignees', 'due', 'start', 'priorities', 'estimate', 'makers'],
  };
  const { opened, projectId, leave } = useOpenedOverList(read.items, behind.focusItem);
  const plain = !isModified({ ...OPEN_VIEW, sort: state.sort }, state);
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col" aria-busy={read.stale}>
      {headLine === null
        ? null
        : createPortal(
            <Lede
              state={state}
              read={read}
              activeProjects={rows.length}
              onlyOpenOfProjects={plain}
            />,
            headLine,
          )}
      <FilterBar
        filter={state.filter}
        only={state.only}
        choices={choices}
        onFilter={(filter) => {
          set({ ...state, filter });
        }}
        onClearOnly={() => {
          set({ ...state, only: null });
        }}
        end={
          <ViewsMenu
            views={views}
            current={current}
            state={state}
            modified={isModified(base, state)}
            writes={writes}
            onShow={show}
            onSaved={settle}
            onReset={() => {
              set(base);
            }}
            onSort={(sort) => {
              set({ ...state, sort });
            }}
          />
        }
      />
      <Body
        read={read}
        state={state}
        onClear={() => {
          set({
            ...state,
            filter: { hideFinished: state.filter.hideFinished === true },
            only: null,
          });
        }}
        table={
          <ItemTable
            items={items}
            whole={read.whole}
            heldNow={read.heldNow}
            moreFailed={read.moreFailed}
            loadMore={read.loadMore}
            retry={read.retry}
            projectOf={projects.byId}
            healthOf={health}
            personOf={personOf}
            today={today}
            openId={opened.id}
            onOpen={opened.open}
            onLeft={leave}
          />
        }
      />
      {opened.id !== null && projectId !== undefined ? (
        <Suspense fallback={<PanelWaiting onClose={opened.close} />}>
          <OpenedOverList projectId={projectId} opened={opened} list={behind} />
        </Suspense>
      ) : null}
    </div>
  );
};

export default AllItemsView;
