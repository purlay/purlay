/**
 * `/w/:slug/projects` — the Overview (design §6.5), the module's front door: which projects are late, which are at risk and
 * why, in the table (`overview-table.tsx`, its own chunk), against the viewer's own day, and the line to the items with no
 * project. With no project in use, the overview's empty state.
 */
import { lazy, Suspense, useRef, useState } from 'react';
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
import { PageHead, WorkPage, pageTitleClasses } from './parts/work-page';
import { useToday } from './today';
import { shortDay } from './health-words';

// Its own chunk: only an address the find made, for a project the overview does not hold, asks for it.
const OpenedProject = lazy(() => import('./opened-project'));
// Its own chunk: only the Overview with projects in use asks for it.
const OverviewTable = lazy(() => import('./overview-table'));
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
  const { t, locale } = useI18n();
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
  const failure = useOverviewFailure();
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
          <OverviewTable
            rows={rows}
            openedId={markedProject}
            // The item takes focus when one is opened; the project's row is only marked beside it.
            focusOpened={openedItem === null}
          />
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

  return (
    <WorkPage title={t('projects.overview.title')}>
      <PageHead
        actions={
          <>
            <DensitySwitch className="max-phone:hidden" />
            {/* A guest only reads projects (design §6.7): nothing offers to make one. */}
            {canEdit && (
              <Link
                to="projectsNew"
                params={{ slug: workspace.slug }}
                className={workButtonLinkClasses}
              >
                <WorkGlyph name="plus" />
                <span>{t('projects.newProject.title')}</span>
              </Link>
            )}
          </>
        }
      >
        <h1 ref={heading} tabIndex={-1} className={pageTitleClasses}>
          {t('projects.overview.title')}
        </h1>
        {rows.length > 0 && (
          // Pretty wrapping: a phone never leaves the day's number alone on the last line (G0a audit B6).
          <div className="mt-1 text-control font-normal text-pretty text-ink-tertiary">
            {t('projects.overview.week', { count: rows.length, date: shortDay(locale, monday) })}
          </div>
        )}
      </PageHead>
      {body}
    </WorkPage>
  );
};
