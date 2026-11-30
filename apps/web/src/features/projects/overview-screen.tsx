/**
 * `/w/:slug/projects` — the Overview (design §6.5), the module's front door: which projects are late, which are at risk and
 * why, in the table (`overview-table.tsx`, its own chunk), against the viewer's own day, and the line to the items with no
 * project. With no project in use, the overview's empty state.
 */
import { lazy, Suspense, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { useMembers } from '../../data/queries';
import { itemInSearch, projectInSearch } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { ListColumn, ListHeader, ListSkeleton } from '../../ui/list-column';
import { Button } from '../../ui/button';
import { ErrorState, GlyphEmptyState } from '../../ui/states';
import { NavToggle, useNav } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { useCanDelete } from './item-change';
import {
  ARCHIVED_TOGGLE_ID,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';
import { ITEM_VIEWS } from './views/item-views';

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
    <p className="text-body text-ink-muted">
      <Link
        to="projectsNone"
        params={{ slug: workspace.slug }}
        className="inline-flex items-center gap-1 rounded-sm text-accent-text hover:underline"
      >
        <Icon name="task-list" size="sm" />
        {t('projects.overview.noProject', { count })}
      </Link>
    </p>
  );
};

export const OverviewScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { search, navigate } = useRoute();
  const { workspace } = useWorkspace();
  const opened = projectInSearch(search);
  const openedItem = itemInSearch(search);
  const members = useMembers(workspace.id).data ?? [];
  const canDelete = useCanDelete();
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
      <Suspense fallback={<ListSkeleton label={t('projects.opened.loading')} />}>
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
  const archive = useArchivedProjects(none);
  const allArchived = none && (archive.data?.pages[0]?.data.length ?? 0) > 0;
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
    body = <ListSkeleton label={t('projects.overview.loading')} />;
  } else if (overview.isError && overview.data === undefined) {
    body = (
      <ErrorState
        framed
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
          <GlyphEmptyState
            glyph="archive"
            tone="accent"
            title={t('projects.overview.allArchived.title')}
            body={t('projects.overview.allArchived.body')}
            action={
              <Button variant="secondary" onClick={showArchived}>
                {t('projects.overview.allArchived.show')}
              </Button>
            }
          />
        ) : (
          <GlyphEmptyState
            glyph="table"
            tone="accent"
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
        <Suspense fallback={<ListSkeleton label={t('projects.overview.loading')} />}>
          <OverviewTable
            rows={rows}
            openedId={markedProject}
            // The item takes focus when one is opened; the project's row is only marked beside it.
            focusOpened={openedItem === null}
          />
        </Suspense>
        <NoProjectLine count={overview.data.noProjectCount} />
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-table-page">
      <ListHeader>
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden"
          >
            <Icon name="table" size="lg" />
          </span>
          <h1 ref={heading} tabIndex={-1} className="whitespace-nowrap text-heading text-ink">
            {t('projects.overview.title')}
          </h1>
          {rows.length > 0 && (
            <span className="truncate text-label text-ink-muted max-narrow:hidden">
              {t('projects.overview.count', { count: rows.length })}
            </span>
          )}
        </div>
      </ListHeader>
      <ListColumn ground="work">{body}</ListColumn>
    </div>
  );
};
