/**
 * `/w/:slug/projects` — the Overview (design §6.5, G0b), the module's front door: how the projects are doing, at a glance. It
 * opens as the dashboard (`dashboard/overview-dashboard.tsx`, the approved v1.5); the table (`overview-table.tsx`) is one
 * switch away, *Dashboard | Table*, in the address (`view=table`) and remembered for the person on this device. Both read
 * the overview against the viewer's own day, with one set of filters, under one head and one filter bar that hold still
 * (spec v1.7 §6): the table is drawn in the dashboard's place. With no project in use, the overview's empty state.
 */
import { asksNewItem, useNewItemKey, withoutNewItem } from './new-item';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { useMembers } from '../../data/queries';
import { PROJECT_PARAM, itemInSearch, projectInSearch } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { useNav } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { useSessionIfAny } from '../session/session';
import { useCanDelete } from './item-change';
import { knownPeople, useCanEditProjects } from './projects-api';
import {
  ARCHIVED_TOGGLE_ID,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';
import { ITEM_VIEWS } from './views/item-views';
import { SkeletonRows, WorkError, WorkState } from './parts/work-states';
import {
  BAND_PRESS,
  GROWN_PRESS,
  WorkButton,
  WorkIconButton,
  workButtonClasses,
} from './parts/work-button';

/**
 * New project is a page of its own (`projectsNew`), so the primary action is a link drawn as the button: at the head row's 32,
 * beside Export and the view switch, so the row lines up (buttons v1 §2).
 */
const workButtonLinkClasses = cn(workButtonClasses('primary', 'control'), GROWN_PRESS);
/**
 * A link in a line of words under the page (the time zone's notice, No project, the archived): its words drawn as they are, its
 * press a control's 32 high round them, a finger's 44 on a phone (UX §13, WCAG 2.5.8).
 */
const LINE_LINK = cn(
  BAND_PRESS,
  'rounded-sm font-medium text-accent-text after:-inset-x-0-5 hover:underline',
);
import { WorkGlyph } from './parts/work-glyph';
import { segmentLook } from './parts/density-switch';
import { SegmentTrack } from './parts/segment-track';
import { preloadable } from './parts/preloadable';
import { PageTitle } from '../../ui/page-head';
import { WorkPage } from './parts/work-page';
import { readStored, writeStored } from './dashboard/stored';
import { useRefetchOnWindowFocus } from './project-store';
import { useProjectDashboardQuery } from './dashboard/queries';
import {
  LEAD_PARAM,
  OVERDUE_PARAM,
  TYPE_PARAM,
  listedIn,
  overdueIn,
  sortIn,
  sortRows,
} from './overview-filter';
import { joinRows, scoped } from './dashboard/model';
import { DashboardLoading } from './dashboard/skeleton';
import { useWorkspaceDays } from './workspace-days';

// Its own chunk: only an address the find made, for a project the overview does not hold, asks for it.
const OpenedProject = lazy(() => import('./opened-project'));
const NewItemDialog = lazy(() => import('./new-item-dialog'));
// Their own chunks: only the Overview with projects in use asks for them. Preloadable (D-369): the view not shown is fetched
// once the page is idle and then drawn directly, so the switch never waits on a chunk or a Suspense boundary.
const tableView = preloadable(() => import('./overview-table'));
const dashboardView = preloadable(() => import('./dashboard/overview-dashboard'));
const OverviewTable = tableView.Component;
const OverviewDashboard = dashboardView.Component;

type OverviewView = 'dashboard' | 'table';
const VIEW_PARAM = 'view';
const REVIEW_PARAM = 'review';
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
  // The rail and the sidebar are named for the morph's length only (`index.css`): held still, not crossfaded with the page.
  const root = document.documentElement;
  root.dataset['morph'] = '';
  const transition = viewing.startViewTransition(() => {
    flushSync(update);
  }) as { readonly finished?: Promise<unknown> } | undefined;
  const done = (): void => {
    delete root.dataset['morph'];
  };
  if (transition?.finished === undefined) done();
  else void transition.finished.then(done, done);
};
// Its own chunk, as on No project: only an address that opens an item in a project asks for it.
const OpenedItem = lazy(() => import('./opened-item'));

const ZONE_NOTICE_KEY = 'purlay.projects.zone-notice';

/**
 * A workspace made before it kept its creator's zone, and never given one, reads its days in UTC (D-375, r5 O1): its owners and
 * admins are told so once, on the Overview, with the way to Settings → General. Put away, it stays away on this device. Nothing
 * for a member, for a workspace with a zone, or where the server says nothing of the setting.
 */
const ZoneNotice = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace, role } = useWorkspace();
  const session = useSessionIfAny();
  const key = `${ZONE_NOTICE_KEY}.${workspace.id}`;
  const [dismissed, setDismissed] = useState(() => readStored<boolean>(key, false));
  const setting = session?.memberships.find(
    (membership) => membership.workspace.id === workspace.id,
  )?.timeZone;
  if (role === 'member' || setting !== null || dismissed) return null;
  return (
    // One line on a wide screen; on a phone the words wrap beside the mark and the link stays with them.
    <p className="mt-6 flex items-start gap-2 text-control font-normal text-ink-tertiary print:hidden">
      <span className="mt-0-5 shrink-0">
        <WorkGlyph name="clock" size="sm" />
      </span>
      <span className="min-w-0">
        {t('projects.dashboard.zone.notice')}{' '}
        <Link
          to="settings"
          params={{ slug: workspace.slug, section: 'general' }}
          className={cn(LINE_LINK, 'whitespace-nowrap')}
        >
          {t('projects.dashboard.zone.set')}
        </Link>
      </span>
      <WorkIconButton
        glyph="close"
        size="sm"
        press="centred"
        label={t('projects.dashboard.zone.dismiss')}
        className="shrink-0"
        onClick={() => {
          setDismissed(true);
          writeStored(key, true);
        }}
      />
    </p>
  );
};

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
        className={cn(LINE_LINK, 'inline-flex items-center gap-2')}
      >
        <WorkGlyph name="tray" size="sm" />
        {t('projects.overview.noProject', { count })}
      </Link>
    </p>
  );
};

export const OverviewScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  // The head's "as of" is the workspace's clock, as every line under it is (r5 PM 2).
  const { format } = useWorkspaceDays();
  // C makes an item here too, in the New item dialog (G1.4, addendum Q6).
  useNewItemKey();
  const { pathname, search, navigate } = useRoute();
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
  const overview = useProjectOverview('cause');
  // The overview's rows are what the dashboard's tiles and the table count: read again on every return to the window, as
  // the dashboard's counts are, so the two never disagree and neither shows the morning's numbers all day.
  useRefetchOnWindowFocus(overview.refetch);
  const failure = useOverviewFailure();
  const queryClient = useQueryClient();
  const dashboardQuery = useProjectDashboardQuery();
  const rows = useMemo(() => overview.data?.rows ?? [], [overview.data]);
  // The head's line and Export are the dashboard's to draw (they name its filters): the places it draws them into.
  const [headLine, setHeadLine] = useState<HTMLElement | null>(null);
  const [headActions, setHeadActions] = useState<HTMLElement | null>(null);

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
          retryTier={canEdit ? 'secondary' : 'primary'}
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
  const tableShown = view === 'table' && !review;
  // The Table lists what the dashboard's Lead and Type filters keep, as the address says (M4): one filter function, the
  // dashboard's. A Type is known only from the dashboard's counts, so they are read for it; until they answer the table waits,
  // and when they fail the Type cannot narrow and is not named, as on the dashboard.
  const chosenLead = new URLSearchParams(search).get(LEAD_PARAM);
  const chosenType = new URLSearchParams(search).get(TYPE_PARAM);
  const readsType = tableShown && chosenType !== null;
  const typeCounts = useQuery({ ...dashboardQuery, enabled: readsType, subscribed: readsType });
  const appliedType = readsType && typeCounts.data !== undefined ? chosenType : null;
  const typeWaits = readsType && typeCounts.data === undefined && !typeCounts.isError;
  const tableRows = useMemo(
    () =>
      chosenLead === null && appliedType === null
        ? rows
        : scoped(joinRows(rows, typeCounts.data), {
            lead: chosenLead,
            type: appliedType,
            health: null,
          }).map(({ row }) => row),
    [rows, typeCounts.data, chosenLead, appliedType],
  );
  // The lead's name a sort reads: a former member as one, nobody apart (the sort puts No lead last).
  const people = knownPeople(members, overview.data?.people);
  const leadName = (leadId: string): string =>
    people?.find((each) => each.id === leadId)?.displayName ?? t('projects.overview.lead.former');
  // What the Table lists, in its order (spec v1.7 §3): its rows, its export and its counts read this one list.
  const tableListed = sortRows(listedIn(tableRows, search), sortIn(search), leadName);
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
    {
      remember = true,
      overdue = false,
      project = null,
    }: { remember?: boolean; overdue?: boolean; project?: string | null } = {},
  ): void => {
    if (remember) writeStored(VIEW_KEY, next);
    const params = new URLSearchParams(search);
    params.set(VIEW_PARAM, next);
    params.delete(REVIEW_PARAM);
    if (overdue) params.set(OVERDUE_PARAM, '1');
    else params.delete(OVERDUE_PARAM);
    // A list narrowed to one project opens the table on that project's row, marked (C-M4).
    if (project !== null) params.set(PROJECT_PARAM, project);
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
  // The Table is drawn inside the dashboard's frame: on the Table both chunks are asked for at once, never one after the other.
  // On the Dashboard the Table's is fetched once the page is idle, so the switch to it never waits on the network.
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (!hasRows) return;
    if (view === 'table') {
      void tableView.preload();
      return;
    }
    const timer = setTimeout(() => {
      void tableView.preload();
    }, IDLE_PRELOAD_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [hasRows, view]);
  const checkedAt =
    overview.dataUpdatedAt === 0 ? null : format.clock(new Date(overview.dataUpdatedAt));

  let body: React.JSX.Element;
  if (overview.isPending) {
    body =
      view === 'table' ? (
        <SkeletonRows label={t('projects.overview.loading')} className="mt-6" />
      ) : (
        <DashboardLoading />
      );
  } else if (overview.isError && overview.data === undefined) {
    body = (
      <WorkError
        className="mt-6"
        title={t('projects.overview.error.title')}
        body={failure(overview.error)}
        failure={overview.error}
        // New project is the head's primary for whoever may make one: Retry beside it is the secondary (D-441).
        retryTier={canEdit ? 'secondary' : 'primary'}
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
          fallback={
            view === 'table' && !review ? (
              <SkeletonRows label={t('projects.overview.loading')} className="mt-6" />
            ) : (
              <DashboardLoading />
            )
          }
        >
          <div className="mt-4">
            <OverviewDashboard
              rows={rows}
              people={overview.data.people}
              headLine={headLine}
              headActions={headActions}
              checkedAt={checkedAt}
              table={
                tableShown
                  ? {
                      node: typeWaits ? (
                        <SkeletonRows label={t('projects.overview.loading')} className="mt-6" />
                      ) : (
                        <OverviewTable
                          rows={tableRows}
                          listed={tableListed}
                          total={rows.length}
                          lead={chosenLead}
                          type={appliedType}
                          leadName={leadName}
                          openedId={markedProject}
                          // The item takes focus when one is opened; the project's row is only marked beside it.
                          focusOpened={openedItem === null}
                        />
                      ),
                      scope: {
                        order: tableListed.map((each) => each.projectId),
                        overdue: overdueIn(search),
                      },
                    }
                  : null
              }
              onTable={(focus, project) => {
                setView('table', {
                  remember: false,
                  overdue: focus === 'overdue',
                  project: project ?? null,
                });
              }}
            />
          </div>
        </Suspense>
        {archivedCount === undefined || archivedCount === 0 ? null : (
          <p className="mt-6 flex items-center gap-2 text-control font-normal text-ink-tertiary">
            <WorkGlyph name="archive" size="sm" />
            {t('projects.overview.archivedNote', { count: archivedCount })}
            <button type="button" onClick={showArchived} className={LINE_LINK}>
              {t('projects.overview.showArchived')}
            </button>
          </p>
        )}
      </>
    );
  }

  /**
   * The Weekly review switch and the Dashboard | Table tabs, in the head's one row of actions (spec v1.6 §1.11, v1.7 §6: on a
   * phone its first row, over the line, with the switch's short name and Export and New project as icons).
   */
  const viewControls = (
    <>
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
        <span data-d="long">{t('projects.dashboard.head.review')}</span>
        <span data-d="short">{t('projects.dashboard.head.reviewShort')}</span>
      </button>
      <SegmentTrack chosen={view} role="tablist" aria-label={t('projects.dashboard.head.views')}>
        {(['dashboard', 'table'] as const).map((each) => (
          <button
            key={each}
            id={`overview-view-${each}`}
            data-view-tab={each}
            type="button"
            role="tab"
            // The Weekly review is on top of a view, and goes back to it: that view's tab stays the selected one.
            aria-selected={view === each}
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
            // A phone draws the tab 40 × 28 (spec v1.7 decision 2): its press reaches 44 high, into the head's own room.
            className={cn(segmentLook(view === each, 'control'), 'max-phone:after:-inset-y-2')}
          >
            <WorkGlyph name={each === 'dashboard' ? 'overview' : 'list'} size="sm" />
            {/* On a phone the tab is its glyph alone (spec v1.7 decision 2): its name stays its accessible name. */}
            <span data-d="vl">
              {each === 'dashboard'
                ? t('projects.dashboard.head.dashboard')
                : t('projects.dashboard.head.table')}
            </span>
          </button>
        ))}
      </SegmentTrack>
    </>
  );
  // While the overview is read, the head has the controls it most likely will: no row of it moves when the answer lands.
  const headFull = rows.length > 0 || overview.isPending;
  const title = review ? t('projects.dashboard.head.reviewTitle') : t('projects.overview.title');
  return (
    <WorkPage title={title}>
      {/* The Overview's head (spec v1.6 §2): the title, one line that names the filters and the week, and one row of actions. It
          holds still while the views morph. */}
      <div className="work-dash-head" data-d="dash-head">
        <div data-d="head-text">
          <PageTitle barred titleRef={heading}>
            {title}
          </PageTitle>
          {overview.isPending ? (
            // While the overview is read the head is drawn as it will stand, so nothing under it moves when it lands.
            <div key="pending-line" data-d="sub" aria-hidden="true">
              {' '}
            </div>
          ) : rows.length === 0 ? null : (
            // One sentence in both views, the dashboard's to draw (spec v1.7 §6): it names the filters and the week.
            <div key="dashboard-line" data-d="sub" ref={setHeadLine} />
          )}
        </div>
        <div data-d="head-actions">
          {headFull ? viewControls : null}
          {/* Export is in both views, in one place (spec v1.7 §6); the Weekly review offers its own ways out, never Export. */}
          {headFull && !review ? (
            <>
              <span data-d="slot" ref={setHeadActions} />
              {/* Export's place while the dashboard is not drawn yet; the dashboard's own takes it (`index.css`). */}
              <span data-d="icon-phone x-wait export">
                <WorkButton
                  glyph="export"
                  press="grown"
                  aria-label={t('projects.dashboard.export.button')}
                  disabled
                >
                  <span>{t('projects.dashboard.export.button')}</span>
                </WorkButton>
              </span>
            </>
          ) : null}
          {/* A guest only reads projects (design §6.7): nothing offers to make one. */}
          {canEdit && (
            <span data-d="icon-phone">
              <Link
                to="projectsNew"
                params={{ slug: workspace.slug }}
                aria-label={t('projects.newProject.title')}
                className={workButtonLinkClasses}
              >
                <WorkGlyph name="plus" />
                <span>{t('projects.newProject.title')}</span>
              </Link>
            </span>
          )}
        </div>
      </div>
      {body}
      <ZoneNotice />
      {canEdit && asksNewItem(search) ? (
        <Suspense fallback={null}>
          <NewItemDialog
            onClose={() => {
              navigate(withoutNewItem(pathname, search), { replace: true });
            }}
          />
        </Suspense>
      ) : null}
    </WorkPage>
  );
};
