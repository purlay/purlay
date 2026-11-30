/**
 * The work items with no project (D-364; every issue of D-254, which projects absorbed, is one): a workspace's list of
 * things to do \u2014 make one, mark it done or open again, change its title, details and assignee, delete it \u2014 seen through
 * one of the item views (`views/item-views.ts`), chosen in the address.
 *
 * - **Painted from the server's answer**, not guessed: every change asks, then reads the list again, and a refusal
 *   is a toast that says why.
 * - **Delete is offered to the one who made the item and to the workspace's owners and admins**, the rule the server
 *   holds (`features/projects/work-items.ts`); anyone else is not shown the button.
 * - **The details are shown as the text they are**, a few lines of them: rendering markdown is chat's work, and the
 *   module does not borrow it.
 *
 * This file is the module's chunk (`manifest.ts`): nothing the shell loads first imports it, and `budget:web` looks for
 * `PROJECTS_SCREEN` in the initial chunks.
 */
import { lazy, Suspense, useId, useMemo, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { WorkItemPage } from '@purlay/types';
import { useProjectsApi } from './projects-api';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { itemInSearch, projectItemHref } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useArrivals } from '../../ui/arrival';
import { ListFilter } from '../../ui/list-column';
import { cn } from '../../ui/cn';
import { useWorkspace } from '../shell/workspace';
import { IssuesRedirect } from './issues-redirect';
import { OverviewScreen } from './overview-screen';
import type { ProjectsScreens } from './manifest';
import { REFUSED, refusedFields, titleReason, useCanDelete, useChange } from './item-change';
import { titleProblem } from './work-item-text';
import {
  ITEM_VIEWS,
  VIEW_PARAM,
  viewIn,
  type ItemView,
  type ItemViewProps,
} from './views/item-views';
import { ViewSwitch } from './views/view-tabs';
import { FieldError, WorkInput, fieldLabelClasses } from './parts/work-field';
import { WorkButton } from './parts/work-button';
import { SkeletonRows, WorkError, WorkState } from './parts/work-states';
import { PageHead, WorkPage, pageTitleClasses } from './parts/work-page';

// Its own chunk: only an address a link made (the find, a notice) asks for it.
const OpenedItem = lazy(() => import('./opened-item'));
// A project's screen, an item's own address and the new project's dialog: each a chunk of its own.
const ProjectScreen = lazy(() => import('./project-screen'));
const ItemRoute = lazy(() => import('./item-route'));
const NewProjectDialog = lazy(() => import('./new-project-dialog'));

/** What `budget:web` looks for in the initial chunks: this screen's code must never be among them. */
export const PROJECTS_SCREEN = 'screen-of-the-projects-module';

const FILTERS = ['all', 'open', 'done'] as const;
type Filter = (typeof FILTERS)[number];

/** The filter an address names; All for anything else. */
export const filterIn = (search: string): Filter => {
  const named = new URLSearchParams(search).get('state');
  return FILTERS.find((filter) => filter === named) ?? 'all';
};

const pagesKey = (workspaceId: string, filter: Filter): readonly unknown[] => [
  ...keys.workItems(workspaceId),
  'pages',
  filter,
];

const useWorkItems = (
  workspaceId: string,
  filter: Filter,
): UseInfiniteQueryResult<InfiniteData<WorkItemPage>> => {
  const api = useProjectsApi();
  return useInfiniteQuery({
    queryKey: pagesKey(workspaceId, filter),
    queryFn: ({ pageParam, signal }) =>
      api.workItems(
        workspaceId,
        {
          project: 'none',
          ...(filter === 'all' ? {} : { state: filter }),
          ...(pageParam === undefined ? {} : { before: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};

const NewWorkItem = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const change = useChange();
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const reasonId = useId();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState(false);
  const problem = titleReason(t, title, tried) ?? (refused ? t(REFUSED.title) : null);
  return (
    // The button stands level with the field, not with the foot of its column, so a reason appearing under the
    // field does not move it; on a narrow window they stack and the reason sits between them.
    <form
      className="mt-6 flex items-start gap-3 max-narrow:flex-col max-narrow:items-stretch"
      onSubmit={(event) => {
        event.preventDefault();
        if (titleProblem(title) !== null) {
          setTried(true);
          field.current?.focus();
          return;
        }
        setBusy(true);
        void change(
          () => api.createWorkItem(workspace.id, { title: title.trim() }),
          t('projects.items.new.failed'),
          (failure) => {
            if (!refusedFields(failure).includes('title')) return false;
            setRefused(true);
            return true;
          },
        ).then((made) => {
          if (made) {
            setTitle('');
            setTried(false);
          }
          setBusy(false);
          // A refused title is put right in its field, where its reason is.
          if (!made) field.current?.focus();
        });
      }}
    >
      <div className="min-w-0 flex-1">
        <label htmlFor={fieldId} className={cn(fieldLabelClasses, 'mt-0')}>
          {t('projects.items.new.title')}
        </label>
        <WorkInput
          ref={field}
          id={fieldId}
          placeholder={t('projects.items.new.placeholder')}
          value={title}
          autoComplete="off"
          invalid={problem !== null}
          {...(problem === null ? {} : { 'aria-describedby': reasonId })}
          onChange={(event) => {
            setTitle(event.target.value);
            setRefused(false);
          }}
        />
        {problem === null ? null : <FieldError id={reasonId}>{problem}</FieldError>}
      </div>
      <div className="flex flex-col">
        {/* As tall as the field's label, so the button lines up with the field itself. */}
        <span aria-hidden="true" className={cn(fieldLabelClasses, 'mt-0 max-narrow:hidden')}>
          &nbsp;
        </span>
        <WorkButton
          type="submit"
          tier="primary"
          glyph="plus"
          aria-busy={busy || undefined}
          disabled={title === '' || busy}
          className="h-input"
        >
          {t('projects.items.new.add')}
        </WorkButton>
      </div>
    </form>
  );
};

export const NoProjectScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate, search } = useRoute();
  const filter = filterIn(search);
  const view = viewIn(search);
  const opened = itemInSearch(search);
  const query = useWorkItems(workspace.id, filter);
  const describe = useDescribeFailure();
  const members = useMembers(workspace.id).data ?? [];
  const items = useMemo(() => (query.data?.pages ?? []).flatMap((page) => page.data), [query.data]);
  const canDelete = useCanDelete();
  // The opened item is shown above the list, so it is not drawn a second time in it.
  const listed = opened === null ? items : items.filter((item) => item.id !== opened);
  const heading = useRef<HTMLHeadingElement>(null);
  // An item just added rises into the list where it now stands; the first page, and a filter's, are not arrivals.
  const arrival = useArrivals(
    query.data === undefined ? undefined : items.map((item) => item.id),
    filter,
  );
  /** The address of this screen with a filter and a view; each left out when it is the first. */
  const address = (next: { readonly filter: Filter; readonly view: ItemView }): string => {
    const params = new URLSearchParams();
    if (next.view.id !== ITEM_VIEWS[0].id) params.set(VIEW_PARAM, next.view.id);
    if (next.filter !== 'all') params.set('state', next.filter);
    const query = params.toString();
    const path = href('projectsNone', { slug: workspace.slug });
    return query === '' ? path : `${path}?${query}`;
  };

  let content: ItemViewProps | React.ReactNode;
  if (query.isPending) {
    content = <SkeletonRows label={t('projects.items.loading')} />;
  } else if (query.isError && query.data === undefined) {
    content = (
      <WorkError
        title={t('projects.items.error.title')}
        body={describe(query.error)}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  } else if (listed.length === 0 && items.length > 0) {
    content = null;
  } else if (items.length === 0) {
    content = (
      <WorkState
        glyph="tray"
        title={t(`projects.items.empty.${filter}`)}
        body={t('projects.items.empty.body')}
      />
    );
  } else {
    content = {
      items: listed,
      members,
      canDelete,
      arrival,
      label: t('projects.none.title'),
      scope: filter,
      heading,
    };
  }

  return (
    <div data-screen={PROJECTS_SCREEN} className="flex min-h-0 flex-1 flex-col">
      <WorkPage title={t('projects.none.title')} className="flex flex-col gap-6">
        <PageHead>
          <h1 ref={heading} tabIndex={-1} className={pageTitleClasses}>
            {t('projects.none.title')}
          </h1>
        </PageHead>
        {opened !== null && (
          <Suspense fallback={<SkeletonRows label={t('projects.opened.loading')} rows={2} />}>
            <OpenedItem
              key={opened}
              itemId={opened}
              view={view}
              members={members}
              canDelete={canDelete}
              heading={heading}
              onClose={() => {
                navigate(address({ filter, view }));
                // The section goes with the address: focus goes on from the screen's heading, not from nothing.
                heading.current?.focus();
              }}
              onInProject={(projectId) => {
                // An item in a project is not one of these: it opens on the Overview, beside its project's row.
                navigate(projectItemHref(workspace.slug, projectId, opened), { replace: true });
              }}
            />
          </Suspense>
        )}
        <NewWorkItem />
        <ViewSwitch
          views={ITEM_VIEWS}
          current={view}
          label={t('projects.views.label')}
          onChoose={(chosen) => {
            navigate(address({ filter, view: chosen }));
          }}
          aside={
            <ListFilter
              label={t('projects.items.filter')}
              value={filter}
              choices={FILTERS.map((choice) => ({
                value: choice,
                label: t(`projects.items.filter.${choice}`),
              }))}
              onChange={(choice) => {
                navigate(address({ filter: choice, view }));
              }}
            />
          }
          content={content}
        />
        {query.hasNextPage && (
          <div className="flex justify-center">
            <WorkButton
              aria-busy={query.isFetchingNextPage || undefined}
              disabled={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('projects.items.more')}
            </WorkButton>
          </div>
        )}
      </WorkPage>
    </div>
  );
};

/** The Overview with the new project's dialog over it; closed, the address is the Overview's again. */
const NewProjectScreen = (): React.JSX.Element => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  return (
    <>
      <OverviewScreen />
      <Suspense fallback={null}>
        <NewProjectDialog
          onClose={() => {
            navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
          }}
        />
      </Suspense>
    </>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkPage title={t('projects.title')}>
      <SkeletonRows label={t('projects.work.loading')} />
    </WorkPage>
  );
};

/** What the manifest's `load` reads: the screen of each of the module's routes. */
export const screens: ProjectsScreens = {
  projectsOverview: OverviewScreen,
  projectsNone: NoProjectScreen,
  projectsNew: NewProjectScreen,
  project: ({ params }) => (
    <Suspense fallback={<Waiting />}>
      {/* Keyed by the project, so another project's screen starts afresh; its item, view and sort change in place. */}
      <ProjectScreen key={params.projectId} params={params} />
    </Suspense>
  ),
  workItem: ({ params }) => (
    <Suspense fallback={<Waiting />}>
      <ItemRoute params={params} />
    </Suspense>
  ),
  issuesRedirect: IssuesRedirect,
};
