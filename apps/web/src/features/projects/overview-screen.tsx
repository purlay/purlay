/**
 * `/w/:slug/projects` — the Overview (design §6.5), the module's front door: which projects are late, which are at risk and
 * why, in the table (`overview-table.tsx`, its own chunk), against the viewer's own day, and the line to the items with no
 * project. With no project in use, the overview's empty state.
 */
import { lazy, Suspense } from 'react';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { projectInSearch } from '../../router/project-addresses';
import { Link, useRoute } from '../../router/router-provider';
import { ListColumn, ListHeader, ListSkeleton } from '../../ui/list-column';
import { ErrorState, GlyphEmptyState } from '../../ui/states';
import { NavToggle } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { useOverviewFailure, useProjectOverview } from './overview-query';

// Its own chunk: only an address the find made, for a project the overview does not hold, asks for it.
const OpenedProject = lazy(() => import('./opened-project'));
// Its own chunk: only the Overview with projects in use asks for it.
const OverviewTable = lazy(() => import('./overview-table'));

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
  const { search } = useRoute();
  const opened = projectInSearch(search);
  const overview = useProjectOverview();
  const failure = useOverviewFailure();
  const rows = overview.data?.rows ?? [];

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
        <GlyphEmptyState
          glyph="table"
          tone="accent"
          title={t('projects.overview.empty.title')}
          body={t('projects.overview.empty.body')}
        />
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
        <Suspense fallback={<ListSkeleton label={t('projects.overview.loading')} />}>
          <OverviewTable rows={rows} openedId={opened} />
        </Suspense>
        <NoProjectLine count={overview.data.noProjectCount} />
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListHeader>
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden"
          >
            <Icon name="table" size="lg" />
          </span>
          <h1 tabIndex={-1} className="whitespace-nowrap text-heading text-ink">
            {t('projects.overview.title')}
          </h1>
          {rows.length > 0 && (
            <span className="truncate text-label text-ink-muted max-narrow:hidden">
              {t('projects.overview.count', { count: rows.length })}
            </span>
          )}
        </div>
      </ListHeader>
      <ListColumn>{body}</ListColumn>
    </div>
  );
};
