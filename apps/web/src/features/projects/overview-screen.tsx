/**
 * `/w/:slug/projects` — the Overview (design §6.5, G0b), the module's front door: how the projects are doing, at a glance. It
 * opens as the dashboard (`dashboard/overview-dashboard.tsx`, the approved v1.5); the grouped table (`overview-table.tsx`) is
 * one switch away, *Dashboard | Table*, in the address (`view=table`) and remembered for the person on this device. Both read
 * the overview against the viewer's own day, with one set of filters. With no project in use, the overview's empty state.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '../../i18n/i18n-provider';
import { useMembers } from '../../data/queries';
import { itemInSearch, projectInSearch } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { useNav } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { useCanDelete } from './item-change';
import { useCanEditProjects } from './projects-api';
import {
  ARCHIVED_TOGGLE_ID,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';
import { ITEM_VIEWS } from './views/item-views';
import { DensitySwitch } from './parts/density-switch';
import { SkeletonRows, WorkError, WorkState } from './parts/work-states';
import { WorkButton, workButtonClasses } from './parts/work-button';

/** New project is a page of its own (`projectsNew`), so the primary action is a link drawn as the button. */
const workButtonLinkClasses = workButtonClasses('primary');
import { WorkGlyph } from './parts/work-glyph';
import { segmentLook } from './parts/density-switch';
import { preloadable } from './parts/preloadable';
import { PageHead, WorkPage, pageTitleClasses } from './parts/work-page';
import { readStored, writeStored } from './dashboard/stored';
import { OverviewSummary } from './overview-summary';
import { cn } from '../../ui/cn';
import { useToday } from './today';
import { useRefetchOnWindowFocus } from './project-store';
import { useProjectDashboardQuery } from './dashboard/queries';
import { shortDay } from './health-words';
import { weekdayDay } from './dashboard/days';
import { addDays } from '@purlay/types';

// Its own chunk: only an address the find made, for a project the overview does not hold, asks for it.
const OpenedProject = lazy(() => import('./opened-project'));
// Their own chunks: only the Overview with projects in use asks for them. Preloadable (D-369): the view not shown is fetched
// once the page is idle and then drawn directly, so the switch never waits on a chunk or a Suspense boundary.
const tableView = preloadable(() => import('./overview-table'));
const dashboardView = preloadable(() => import('./dashboard/overview-dashboard'));
const OverviewTable = tableView.Component;
const OverviewDashboard = dashboardView.Component;

type OverviewView = 'dashboard' | 'table';
const VIEW_PARAM = 'view';
const REVIEW_PARAM = 'review';
const OVERDUE_PARAM = 'overdue';
const VIEW_KEY = 'purlay.projects.overview.view';
/** How long after the Overview settles the other view's chunk is fetched. */
const IDLE_PRELOAD_MS = 1500;

/** The view the address names, else the one the person chose last on this device, else the dashboard. */
const viewIn = (search: string): OverviewView => {
  const named = new URLSearchParams(search).get(VIEW_PARAM);
  if (named === 'table' || named === 'dashboard') return named;
  return readStored<OverviewView>(VIEW_KEY, 'dashboard') === 'table' ? 'table' : 'dashboard';
};

/** A change of view as one movement: each project's name flies to its place, the rest crossfades; at once when motion is reduced. */
const morph = (update: () => void): void => {
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const viewing = document as Document & {
    startViewTransition?: (this: Document, callback: () => void) => unknown;
  };
  if (reduced || typeof viewing.startViewTransition !== 'function') {
    update();
    return;
  }
  viewing.startViewTransition(() => {
    flushSync(update);
  });
};
// Its own chunk, as on No project: only an address that opens an item in a project asks for it.
const OpenedItem = lazy(() => import('./opened-item'));

/** The line to the items with no project, drawn only while there are some. */
const NoProjectLine = ({ count }: { readonly count: number }): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  if (count === 0) return null;
  return (
    <p className="mt-6 text-control text-ink-tertiary">
      <Link
        to="projectsNone"
        params={{ slug: workspace.slug }}
        className="relative inline-flex items-center gap-2 rounded-sm font-medium text-accent-text after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:underline"
      >
        <WorkGlyph name="tray" size="sm" />
        {t('projects.overview.noProject', { count })}
      </Link>
    </p>
  );
};

export const OverviewScreen = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { search, navigate } = useRoute();
  const { workspace } = useWorkspace();
  const opened = projectInSearch(search);
  const openedItem = itemInSearch(search);
  const members = useMembers(workspace.id).data ?? [];
  const canDelete = useCanDelete();
  const canEdit = useCanEditProjects();
  const heading = useRef<HTMLHeadingElement>(null);
  // The project of the item opened here, once the item is read: its row is marked, beside the item.
  const [itemProject, setItemProject] = useState<{ item: string; project: string } | null>(null);
  const markedProject =
    opened ??
    (itemProject !== null && itemProject.item === openedItem ? itemProject.project : null);
  const overview = useProjectOverview();
  // The overview's rows are what the dashboard's tiles and the table count: read again on every return to the window, as
  // the dashboard's counts are, so the two never disagree and neither shows the morning's numbers all day.
  useRefetchOnWindowFocus(overview.refetch);
  const failure = useOverviewFailure();
  const queryClient = useQueryClient();
  const dashboardQuery = useProjectDashboardQuery();
  const dashboardRead = useRef(dashboardQuery);
  dashboardRead.current = dashboardQuery;
  const rows = overview.data?.rows ?? [];

  const itemSection =
    openedItem === null ? null : (
      <Suspense fallback={<SkeletonRows label={t('projects.opened.loading')} rows={2} />}>
        <OpenedItem
          key={openedItem}
          itemId={openedItem}
          view={ITEM_VIEWS[0]}
          members={members}
          canDelete={canDelete}
          heading={heading}
          onClose={() => {
            navigate(href('projectsOverview', { slug: workspace.slug }));
            heading.current?.focus();
          }}
          onInProject={(project) => {
            setItemProject({ item: openedItem, project });
          }}
        />
      </Suspense>
    );

  // With no project in use, "no projects yet" is said only where none is archived either: an archive is not nothing.
  const none = overview.data !== undefined && rows.length === 0;
  const archive = useArchivedProjects(true);
  const archivedFirst = archive.data?.pages[0];
  const allArchived = none && (archivedFirst?.data.length ?? 0) > 0;
  const archivedCount =
    archivedFirst !== undefined && !archive.hasNextPage ? archivedFirst.data.length : undefined;
  const today = useToday();
  const nav = useNav();
  /** To the sidebar's archive: open where the sidebar is an overlay, then focus on its Archived section. */
  const showArchived = (): void => {
    if (nav?.narrow === true) {
      nav.focusOnOpen.current = ARCHIVED_TOGGLE_ID;
      nav.setOpen(true);
      return;
    }
    document.getElementById(ARCHIVED_TOGGLE_ID)?.focus();
  };

  const view = viewIn(search);
  const review = new URLSearchParams(search).get(REVIEW_PARAM) === '1';
  const goTo = (params: URLSearchParams): void => {
    const path = href('projectsOverview', { slug: workspace.slug });
    const query = params.toString();
    navigate(query === '' ? path : `${path}?${query}`);
  };
  /**
   * To the other view. Only the person's own choice of tab is remembered on this device: a number on the dashboard that
   * opens the table (the Overdue tile, "Open in the table") goes there for this visit, and Back returns to the dashboard.
   */
  const setView = (
    next: OverviewView,
    { remember = true, overdue = false }: { remember?: boolean; overdue?: boolean } = {},
  ): void => {
    if (remember) writeStored(VIEW_KEY, next);
    const params = new URLSearchParams(search);
    params.set(VIEW_PARAM, next);
    params.delete(REVIEW_PARAM);
    if (overdue) params.set(OVERDUE_PARAM, '1');
    else params.delete(OVERDUE_PARAM);
    // Never a morph into a skeleton: with the dashboard's counts not read yet, the view changes at once.
    const ready =
      next === 'table' || queryClient.getQueryData(dashboardQuery.queryKey) !== undefined;
    if (ready)
      morph(() => {
        goTo(params);
      });
    else goTo(params);
    requestAnimationFrame(() => {
      // The tab that is shown: the head's, or on a phone the row's under it.
      const tabs = [...document.querySelectorAll<HTMLElement>(`[data-view-tab="${next}"]`)];
      tabs.find((tab) => tab.offsetParent !== null)?.focus();
    });
  };
  const setReview = (on: boolean): void => {
    const params = new URLSearchParams(search);
    if (on) params.set(REVIEW_PARAM, '1');
    else params.delete(REVIEW_PARAM);
    goTo(params);
  };
  // The view not shown is fetched once the page is idle, so the switch to it never waits on the network.
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (!hasRows) return;
    const timer = setTimeout(() => {
      void (view === 'table' ? dashboardView.preload() : tableView.preload());
      // On the Table, the dashboard's counts are read ahead too, so a switch back draws them at once.
      // A read that fails here is not said: the dashboard asks again when it is opened, and says it there.
      if (view === 'table') queryClient.query(dashboardRead.current).catch(() => undefined);
    }, IDLE_PRELOAD_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [hasRows, view, queryClient]);
  const checkedAt =
    overview.dataUpdatedAt === 0 ? null : format.clock(new Date(overview.dataUpdatedAt));
  const activeCount = rows.filter((row) => row.health !== 'done').length;

  let body: React.JSX.Element;
  if (overview.isPending) {
    body = <SkeletonRows label={t('projects.overview.loading')} className="mt-6" />;
  } else if (overview.isError && overview.data === undefined) {
    body = (
      <WorkError
        className="mt-6"
        title={t('projects.overview.error.title')}
        body={failure(overview.error)}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void overview.refetch();
        }}
      />
    );
  } else if (rows.length === 0) {
    body = (
      <>
        {opened !== null && (
          <Suspense fallback={null}>
            <OpenedProject key={opened} />
          </Suspense>
        )}
        {itemSection}
        {allArchived ? (
          <WorkState
            className="mt-6"
            glyph="archive"
            title={t('projects.overview.allArchived.title')}
            body={t('projects.overview.allArchived.body')}
            actions={
              <WorkButton onClick={showArchived}>
                {t('projects.overview.allArchived.show')}
              </WorkButton>
            }
          />
        ) : (
          <WorkState
            className="mt-6"
            glyph="overview"
            title={t('projects.overview.empty.title')}
            body={t('projects.overview.empty.body')}
          />
        )}
        <NoProjectLine count={overview.data.noProjectCount} />
      </>
    );
  } else {
    // A project the find opened is its row in the table; one the overview does not hold is said to be out of use.
    const notInUse = opened !== null && !rows.some((row) => row.projectId === opened);
    body = (
      <>
        {notInUse && (
          <Suspense fallback={null}>
            <OpenedProject key={opened} />
          </Suspense>
        )}
        {itemSection}
        <Suspense
          fallback={<SkeletonRows label={t('projects.overview.loading')} className="mt-6" />}
        >
          {view === 'table' && !review ? <OverviewSummary rows={rows} today={today} /> : null}
          {view === 'table' && !review ? (
            <OverviewTable
              rows={rows}
              openedId={markedProject}
              // The item takes focus when one is opened; the project's row is only marked beside it.
              focusOpened={openedItem === null}
            />
          ) : (
            <div className="mt-5">
              <OverviewDashboard
                rows={rows}
                people={overview.data.people}
                onTable={(focus) => {
                  setView('table', { remember: false, overdue: focus === 'overdue' });
                }}
              />
            </div>
          )}
        </Suspense>
        {archivedCount === undefined || archivedCount === 0 ? null : (
          <p className="mt-6 flex items-center gap-2 text-control font-normal text-ink-tertiary">
            <WorkGlyph name="archive" size="sm" />
            {t('projects.overview.archivedNote', { count: archivedCount })}
            <button
              type="button"
              onClick={showArchived}
              className="relative rounded-sm font-medium text-accent-text after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:underline max-phone:after:-inset-y-1-5"
            >
              {t('projects.overview.showArchived')}
            </button>
          </p>
        )}
      </>
    );
  }

  // The week the overview is read in: the Monday of the viewer's own day.
  const monday = ((): string => {
    const [year = 1970, month = 1, date = 1] = today.split('-').map(Number);
    const at = new Date(Date.UTC(year, month - 1, date));
    at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
    return at.toISOString().slice(0, 10);
  })();

  /** The Weekly review switch and the Dashboard | Table tabs: in the head beside the title, on a phone in a row of their own under it. */
  const viewControls = (place: 'head' | 'phone'): React.JSX.Element => (
    <span
      className={cn(
        place === 'head'
          ? 'flex items-center gap-2 max-phone:hidden'
          : 'mt-3 hidden flex-wrap items-center gap-2 max-phone:flex',
        // Controls are not printed: the paper copy is the content.
        'print:hidden',
      )}
    >
      <button
        type="button"
        role="switch"
        aria-checked={review}
        data-d="switch"
        className="work-dash-switch"
        onClick={() => {
          setReview(!review);
        }}
      >
        <span data-d="track" aria-hidden="true" />
        {t('projects.dashboard.head.review')}
      </button>
      <div
        role="tablist"
        aria-label={t('projects.dashboard.head.views')}
        className="inline-flex shrink-0 rounded-primary bg-surface-well p-0-5"
      >
        {(['dashboard', 'table'] as const).map((each) => (
          <button
            key={each}
            id={place === 'head' ? `overview-view-${each}` : undefined}
            data-view-tab={each}
            type="button"
            role="tab"
            aria-selected={view === each && !review}
            tabIndex={view === each ? 0 : -1}
            // The other view's chunk is asked for as the pointer or the keyboard comes near, so the switch is instant.
            onPointerEnter={() => {
              void (each === 'table' ? tableView.preload() : dashboardView.preload());
            }}
            onFocus={() => {
              void (each === 'table' ? tableView.preload() : dashboardView.preload());
            }}
            onClick={() => {
              if (review) setReview(false);
              if (view !== each) setView(each);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              setView(each === 'dashboard' ? 'table' : 'dashboard');
            }}
            className={cn(segmentLook(view === each && !review, 'control'), 'max-phone:h-10')}
          >
            <WorkGlyph name={each === 'dashboard' ? 'overview' : 'list'} size="sm" />
            {each === 'dashboard'
              ? t('projects.dashboard.head.dashboard')
              : t('projects.dashboard.head.table')}
          </button>
        ))}
      </div>
    </span>
  );

  return (
    <WorkPage title={t('projects.overview.title')}>
      <PageHead
        actions={
          <>
            {rows.length > 0 ? viewControls('head') : null}
            {view === 'table' && !review ? <DensitySwitch className="max-phone:hidden" /> : null}
            {/* A guest only reads projects (design §6.7): nothing offers to make one. */}
            {canEdit && (
              <Link
                to="projectsNew"
                params={{ slug: workspace.slug }}
                className={cn(workButtonLinkClasses, 'print:hidden')}
              >
                <WorkGlyph name="plus" />
                <span>{t('projects.newProject.title')}</span>
              </Link>
            )}
          </>
        }
      >
        <h1 ref={heading} tabIndex={-1} className={pageTitleClasses}>
          {review ? t('projects.dashboard.head.reviewTitle') : t('projects.overview.title')}
        </h1>
        {rows.length > 0 && (
          // Pretty wrapping: a phone never leaves the day's number alone on the last line (G0a audit B6).
          <div className="mt-1 text-control font-normal text-pretty text-ink-tertiary">
            {view === 'table' && !review
              ? t('projects.dashboard.head.tableLine', { count: rows.length })
              : t('projects.dashboard.head.line', {
                  count: activeCount,
                  date: shortDay(locale, monday),
                  since: weekdayDay(locale, addDays(today, -7)),
                })}
          </div>
        )}
        {rows.length > 0 && checkedAt !== null ? (
          <div className="mt-0-5 flex items-center gap-1 text-nav-count text-ink-tertiary">
            <WorkGlyph name="clock" size="xs" />
            {t('projects.dashboard.head.asOf', { time: checkedAt })}
          </div>
        ) : null}
      </PageHead>
      {rows.length > 0 ? viewControls('phone') : null}
      {body}
    </WorkPage>
  );
};
